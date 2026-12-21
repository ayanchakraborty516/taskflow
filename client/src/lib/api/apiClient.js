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
 * 7. Only expired or rotated access tokens can trigger automatic recovery.
 * 8. Epoch-guarded token store updates: stale refresh responses after logout or re-login are discarded.
 * 9. Bounded recovery for HTTP 409 concurrency collisions; retries once with rotated cookie.
 */

import { tokenStore } from '../security/tokenStore.js';
import { ApiError } from './apiError.js';
import { tabCoordinator } from '../security/tabCoordinator.js';

// Supports Vercel -> Render cross-origin deployments via VITE_API_BASE_URL,
// defaulting to relative /api/v1 in local development (proxied by Vite).
export const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api/v1').replace(
  /\/+$/,
  ''
);

const DEFAULT_API_BASE = API_BASE_URL;

export class ApiClient {
  constructor(baseUrl = DEFAULT_API_BASE) {
    this.baseUrl = baseUrl;
    this.refreshPromise = null;
    this.lastRecovery = null;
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
    if (endpoint.startsWith('//')) return false;
    if (endpoint.startsWith('/')) return true;

    try {
      const targetUrl = new URL(endpoint, window.location.origin);
      if (targetUrl.origin === window.location.origin) return true;
      if (this.baseUrl.startsWith('http')) {
        const apiOrigin = new URL(this.baseUrl).origin;
        if (targetUrl.origin === apiOrigin) return true;
      }
      return false;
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
    const requestEpoch = tokenStore.getEpoch();
    const usesStoredToken = isFirstParty && token && !headers.has('Authorization');
    if (usesStoredToken) {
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
        endpoint.includes('/auth/sync') ||
        endpoint.includes('/auth/forgot-password') ||
        endpoint.includes('/auth/reset-password');

      let parsedErrorData = null;
      try {
        parsedErrorData = await response.json();
      } catch {
        // Response body may not be JSON
      }

      const apiError = ApiError.fromResponse(response, parsedErrorData);

      const sameEpoch = requestEpoch === tokenStore.getEpoch();
      if (apiError.isSessionRevoked && usesStoredToken && sameEpoch) {
        this._notifySessionRevoked(apiError);
        throw apiError;
      }

      const rotated = apiError.code === 'SESSION_ROTATED';
      if (
        usesStoredToken &&
        !options._isRetry &&
        !isPublicAuthRoute &&
        (rotated || apiError.isRecoverableExpiredToken)
      ) {
        // A parallel request may have already recovered our exact session.
        // Never replay an old request under a new login.
        if (sameEpoch) {
          await this.executeSingleFlightRefresh(rotated ? token : null);
        }
        if (
          this.lastRecovery?.from === requestEpoch &&
          this.lastRecovery.to === tokenStore.getEpoch()
        ) {
          return this.request(endpoint, { ...options, _isRetry: true });
        }
      }

      throw apiError;
    }

    if (response.ok && options._asBlob) return response.blob();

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
   * Share one cookie rotation or same-family synchronization across concurrent
   * requests. Only the tab holding the Web Lock may contact the auth endpoint.
   */
  async executeSingleFlightRefresh(rotatedAccessToken = null) {
    if (this.refreshPromise) return this.refreshPromise;

    const startEpoch = tokenStore.getEpoch();
    const checkEpoch = () => {
      if (tokenStore.getEpoch() !== startEpoch) {
        throw new ApiError('Session changed while refresh was in flight.', {
          status: 401,
          code: 'SESSION_REVOKED',
        });
      }
    };

    this.refreshPromise = tabCoordinator
      .withRefreshLock(async () => {
        const url = this.baseUrl + (rotatedAccessToken ? '/auth/sync' : '/auth/refresh');
        const headers = new Headers({
          'Content-Type': 'application/json',
          'X-TaskFlow-Client': 'web',
        });
        if (rotatedAccessToken)
          headers.set('Authorization', `Bearer ${rotatedAccessToken}`);

        const exchange = async () => {
          checkEpoch();
          try {
            return await fetch(url, {
              method: 'POST',
              headers,
              credentials: 'include',
              body: '{}',
            });
          } catch (error) {
            throw ApiError.fromError(error);
          }
        };

        let response = await exchange();
        if (!rotatedAccessToken && response.status === 409) {
          await new Promise(resolve => setTimeout(resolve, 150 + Math.random() * 100));
          response = await exchange();
        }

        const data = await response.json().catch(() => ({}));
        checkEpoch();
        if (!response.ok) {
          const apiErr = ApiError.fromResponse(response, data);
          if (apiErr.isSessionRevoked) this._notifySessionRevoked(apiErr);
          throw apiErr;
        }

        const { accessToken, expiresIn } = data?.data || data || {};
        if (typeof accessToken !== 'string' || !accessToken.trim()) {
          throw new ApiError('Malformed refresh response: missing accessToken.', {
            status: 500,
          });
        }

        const newEpoch = tokenStore.setAccessToken(accessToken, expiresIn);
        this.lastRecovery = { from: startEpoch, to: newEpoch };
        return accessToken;
      })
      .finally(() => {
        this.refreshPromise = null;
      });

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

  upload(endpoint, formData, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'POST',
      body: formData,
    });
  }

  downloadBlob(endpoint, options = {}) {
    return this.get(endpoint, { ...options, _asBlob: true });
  }
}

export const apiClient = new ApiClient();
export default apiClient;
