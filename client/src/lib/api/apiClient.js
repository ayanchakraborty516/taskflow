/**
 * TaskFlow 2.0 — Secure Fetch API Client
 *
 * Architecture Invariants:
 * 1. Uses native window.fetch.
 * 2. In-memory access JWT attached strictly via Authorization: Bearer header.
 * 3. Never transmits credentials or tokens to untrusted third-party origins.
 * 4. X-TaskFlow-Client: web header attached to state-changing mutations.
 * 5. Single-flight refresh mutex: concurrent 401s share a single refresh execution.
 * 6. Never refreshes the refresh endpoint, login, register, password reset, or non-recoverable error codes.
 * 7. Refresh requires an active token in memory and explicit TOKEN_EXPIRED / ACCESS_TOKEN_EXPIRED code.
 * 8. Epoch-guarded token store updates: stale refresh responses after logout or re-login are discarded.
 * 9. Bounded recovery for HTTP 409 concurrency collisions; retries once with rotated cookie.
 */

import { tokenStore } from '../security/tokenStore.js';
import { ApiError } from './apiError.js';

// Default to relative /api/v1 in local development (proxied by Vite)
const DEFAULT_API_BASE = '/api/v1';

export class ApiClient {
  constructor(baseUrl = DEFAULT_API_BASE) {
    this.baseUrl = baseUrl;
    this.refreshPromise = null;
    this.sessionRevokedListeners = new Set();
  }

  /**
   * Registers a listener to be notified when fatal session revocation occurs.
   *
   * @param {Function} listener
   * @returns {Function} Unsubscribe function
   */
  onSessionRevoked(listener) {
    if (typeof listener === 'function') {
      this.sessionRevokedListeners.add(listener);
    }
    return () => this.sessionRevokedListeners.delete(listener);
  }

  /**
   * Broadcasts fatal session termination to registered auth listeners.
   *
   * @private
   */
  _notifySessionRevoked(error) {
    tokenStore.clearAccessToken();
    for (const listener of this.sessionRevokedListeners) {
      try {
        listener(error);
      } catch {
        // Suppress listener errors during teardown
      }
    }
  }

  /**
   * Validates whether an endpoint target is a trusted first-party destination.
   *
   * @param {string} endpoint
   * @returns {boolean}
   */
  isTrustedTarget(endpoint) {
    if (typeof endpoint !== 'string') return false;
    // Relative paths are always trusted first-party
    if (endpoint.startsWith('/')) return true;

    try {
      const targetUrl = new URL(endpoint, window.location.origin);
      return targetUrl.origin === window.location.origin;
    } catch {
      return false;
    }
  }

  /**
   * Core request dispatcher with authentication header injection, error parsing,
   * and single-flight refresh interception.
   *
   * @param {string} endpoint - Path relative to baseUrl (e.g. '/auth/me')
   * @param {Object} [options={}] - Standard fetch RequestInit options
   * @returns {Promise<any>} Parsed response data
   */
  async request(endpoint, options = {}) {
    const isFirstParty = this.isTrustedTarget(endpoint);
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;

    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});

    // Ensure JSON content-type if a body is present and not explicitly set
    if (
      options.body &&
      typeof options.body === 'string' &&
      !headers.has('Content-Type')
    ) {
      headers.set('Content-Type', 'application/json');
    }

    // Attach custom CSRF header on state-changing requests to trusted endpoints
    if (isFirstParty && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers.set('X-TaskFlow-Client', 'web');
    }

    // Attach Authorization header if token exists and not already provided
    const token = tokenStore.getAccessToken();
    if (isFirstParty && token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    // Include credentials for cookie transmission on first-party calls
    const fetchConfig = {
      ...options,
      method,
      headers,
      credentials: isFirstParty ? options.credentials || 'include' : 'omit',
    };

    let response;
    try {
      response = await fetch(url, fetchConfig);
    } catch (fetchError) {
      throw ApiError.fromError(fetchError);
    }

    // Handle 204 No Content or 205 Reset Content
    if (response.status === 204 || response.status === 205) {
      return null;
    }

    // Intercept 401 Unauthorized for eligible requests
    if (response.status === 401) {
      const isPublicAuthRoute =
        endpoint.includes('/auth/login') ||
        endpoint.includes('/auth/register') ||
        endpoint.includes('/auth/refresh') ||
        endpoint.includes('/auth/forgot-password') ||
        endpoint.includes('/auth/reset-password');

      let parsedErrorData = null;
      try {
        parsedErrorData = await response.clone().json();
      } catch {
        // Response body may not be JSON
      }

      const apiError = ApiError.fromResponse(response, parsedErrorData);

      // Check for unrecoverable session revocation
      if (apiError.isSessionRevoked) {
        this._notifySessionRevoked(apiError);
        throw apiError;
      }

      const hasToken = tokenStore.hasAccessToken();

      // Refresh ONLY when:
      // 1. Request targets a protected endpoint (!isPublicAuthRoute)
      // 2. An access token is present in memory (hasToken)
      // 3. Response indicates a recoverable access-token expiration condition
      // 4. Request has not already been retried (!options._isRetry)
      if (
        !options._isRetry &&
        !isPublicAuthRoute &&
        hasToken &&
        apiError.isRecoverableExpiredToken
      ) {
        try {
          const newAccessToken = await this.executeSingleFlightRefresh();

          // Retry the original request once with fresh access token
          const retryHeaders = new Headers(options.headers || {});
          if (
            options.body &&
            typeof options.body === 'string' &&
            !retryHeaders.has('Content-Type')
          ) {
            retryHeaders.set('Content-Type', 'application/json');
          }
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            retryHeaders.set('X-TaskFlow-Client', 'web');
          }
          retryHeaders.set('Authorization', `Bearer ${newAccessToken}`);

          return await this.request(endpoint, {
            ...options,
            headers: retryHeaders,
            _isRetry: true,
          });
        } catch (refreshError) {
          // If refresh failed with fatal revocation, notify listeners
          if (refreshError instanceof ApiError && refreshError.isSessionRevoked) {
            this._notifySessionRevoked(refreshError);
          }
          throw refreshError;
        }
      }

      throw apiError;
    }

    // Parse JSON payload or handle HTTP error codes
    let data = null;
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (jsonError) {
        throw new ApiError('Failed to parse server response as JSON.', {
          status: response.status,
          details: jsonError.message,
        });
      }
    } else {
      data = await response.text();
    }

    if (!response.ok) {
      throw ApiError.fromResponse(response, typeof data === 'object' ? data : {});
    }

    return data?.data !== undefined ? data.data : data;
  }

  /**
   * Executes or joins the active single-flight token rotation promise.
   * Ensures that multiple simultaneous 401s trigger exactly one /auth/refresh network call.
   *
   * Epoch protection guarantees that if logout or a newer login occurred while in flight,
   * the stale refresh token is discarded and never restored to memory.
   *
   * @returns {Promise<string>} Fresh access token
   */
  async executeSingleFlightRefresh() {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const startEpoch = tokenStore.getEpoch();

    this.refreshPromise = (async () => {
      try {
        const refreshUrl = `${this.baseUrl}/auth/refresh`;
        const headers = new Headers({
          'Content-Type': 'application/json',
          'X-TaskFlow-Client': 'web',
        });

        let response;
        try {
          response = await fetch(refreshUrl, {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify({}),
          });
        } catch (networkErr) {
          throw ApiError.fromError(networkErr);
        }

        // Handle HTTP 409 Concurrency Collision
        if (response.status === 409) {
          // Bounded recovery: another flight/tab rotated the cookie within the grace window.
          // Wait 200ms with jitter for cookie to settle in shared browser jar.
          await new Promise(resolve => setTimeout(resolve, 150 + Math.random() * 100));

          // If session was invalidated during wait, abort
          if (tokenStore.getEpoch() !== startEpoch) {
            throw new ApiError('Session was terminated while refresh was in flight.', {
              status: 401,
              code: 'SESSION_REVOKED',
            });
          }

          // Retry refresh once with rotated cookie from cookie jar
          try {
            response = await fetch(refreshUrl, {
              method: 'POST',
              headers,
              credentials: 'include',
              body: JSON.stringify({}),
            });
          } catch (retryErr) {
            throw ApiError.fromError(retryErr);
          }
        }

        let data = {};
        try {
          data = await response.json();
        } catch {
          // Ignore parse failure
        }

        if (!response.ok) {
          const apiErr = ApiError.fromResponse(response, data);
          if (apiErr.isSessionRevoked) {
            this._notifySessionRevoked(apiErr);
          }
          throw apiErr;
        }

        const payload = data?.data || data;
        const newAccessToken = payload?.accessToken;
        const expiresIn = payload?.expiresIn;

        if (!newAccessToken || typeof newAccessToken !== 'string') {
          throw new ApiError('Malformed refresh response: missing accessToken.', {
            status: 500,
          });
        }

        // Epoch Race Guard: verify no logout, session revocation, or newer login occurred while in flight
        if (tokenStore.getEpoch() !== startEpoch) {
          throw new ApiError('Session was terminated while refresh was in flight.', {
            status: 401,
            code: 'SESSION_REVOKED',
          });
        }

        tokenStore.setAccessToken(newAccessToken, expiresIn);
        return newAccessToken;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  // HTTP Method Convenience Helpers
  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  post(endpoint, body = null, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'POST',
      body: body !== null && typeof body === 'object' ? JSON.stringify(body) : body,
    });
  }

  put(endpoint, body = null, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'PUT',
      body: body !== null && typeof body === 'object' ? JSON.stringify(body) : body,
    });
  }

  patch(endpoint, body = null, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'PATCH',
      body: body !== null && typeof body === 'object' ? JSON.stringify(body) : body,
    });
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
export default apiClient;
