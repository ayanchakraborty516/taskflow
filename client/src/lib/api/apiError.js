/**
 * TaskFlow 2.0 — Structured API Error
 *
 * Encapsulates backend error payloads, HTTP status codes, network failures,
 * and request cancellations without leaking sensitive request parameters.
 */

export const FATAL_SESSION_CODES = new Set([
  'SESSION_FAMILY_REVOKED',
  'SESSION_REVOKED_REPLAY_DETECTED',
  'SESSION_EXPIRED',
  'ACCOUNT_DEACTIVATED',
  'INVALID_SESSION',
  'USER_NOT_FOUND',
]);

export const NON_RETRYABLE_AUTH_CODES = new Set([
  'INVALID_CREDENTIALS',
  'INVALID_CURRENT_PASSWORD',
  'INVALID_OR_EXPIRED_TOKEN',
  'INVALID_RESET_TOKEN',
  'PASSWORD_REUSE_FORBIDDEN',
  'CONCURRENT_CREDENTIAL_MUTATION',
  'VALIDATION_ERROR',
  'RATE_LIMIT_EXCEEDED',
  'FORBIDDEN_ORIGIN',
  'MISSING_REQUIRED_HEADER',
  ...FATAL_SESSION_CODES,
]);

export const RECOVERABLE_TOKEN_CODES = new Set([
  'TOKEN_EXPIRED',
  'ACCESS_TOKEN_EXPIRED',
  'SESSION_REVOKED',
]);

export class ApiError extends Error {
  /**
   * @param {string} message - User-safe error message
   * @param {Object} [options]
   * @param {number|null} [options.status=null] - HTTP status code
   * @param {string|null} [options.code=null] - Backend business error code
   * @param {Object|null} [options.details=null] - Optional validation error details
   * @param {boolean} [options.isNetworkError=false] - True if caused by fetch failure / offline
   * @param {boolean} [options.isAborted=false] - True if aborted via AbortSignal
   */
  constructor(
    message,
    {
      status = null,
      code = null,
      details = null,
      isNetworkError = false,
      isAborted = false,
    } = {}
  ) {
    super(message || 'An unexpected error occurred');
    this.name = 'ApiError';
    this.status = typeof status === 'number' ? status : null;
    this.code = typeof code === 'string' ? code : null;
    this.details = details;
    this.isNetworkError = Boolean(isNetworkError);
    this.isAborted = Boolean(isAborted);
  }

  /**
   * Identifies whether this error indicates permanent session termination / revocation.
   *
   * @returns {boolean}
   */
  get isSessionRevoked() {
    return (
      FATAL_SESSION_CODES.has(this.code) ||
      (this.status === 401 && FATAL_SESSION_CODES.has(this.code)) ||
      (this.status === 403 && this.code === 'ACCOUNT_DEACTIVATED')
    );
  }

  /**
   * Identifies whether the error represents a recoverable expired access-token condition
   * that can be resolved via silent token rotation.
   *
   * Strictly limits recovery to explicit access token expiration codes.
   * Never matches generic unauthorized (401), invalid credentials, or non-authentication errors.
   *
   * @returns {boolean}
   */
  get isRecoverableExpiredToken() {
    if (this.status !== 401) return false;
    if (NON_RETRYABLE_AUTH_CODES.has(this.code)) return false;

    return RECOVERABLE_TOKEN_CODES.has(this.code);
  }

  /**
   * Factory method to build ApiError from an HTTP response and parsed body.
   *
   * @param {Response} response
   * @param {Object} [data]
   * @returns {ApiError}
   */
  static fromResponse(response, data = {}) {
    const errorPayload = data?.error || {};
    const code = errorPayload.code || null;
    const message =
      errorPayload.message ||
      (response.status === 404
        ? 'Resource not found'
        : response.status === 403
          ? 'Access forbidden'
          : response.status === 401
            ? 'Authentication required'
            : response.status === 429
              ? 'Too many requests. Please try again later.'
              : `Request failed with status ${response.status}`);

    return new ApiError(message, {
      status: response.status,
      code,
      details: errorPayload.details || null,
    });
  }

  /**
   * Factory method to normalize native fetch errors (AbortError, TypeError, offline).
   *
   * @param {Error} error
   * @returns {ApiError}
   */
  static fromError(error) {
    if (error instanceof ApiError) return error;

    if (error?.name === 'AbortError') {
      return new ApiError('Request was cancelled.', { isAborted: true });
    }

    if (
      error instanceof TypeError ||
      error?.message?.includes('fetch') ||
      error?.message?.includes('network') ||
      error?.message?.includes('Failed to fetch')
    ) {
      return new ApiError(
        'Unable to connect to the server. Please check your network connection.',
        { isNetworkError: true }
      );
    }

    return new ApiError(error?.message || 'An unexpected error occurred.');
  }
}

export default ApiError;
