/**
 * TaskFlow 2.0 — In-Memory Access Token Store
 *
 * Security Invariants:
 * 1. The access JWT is stored exclusively in module-scoped JavaScript heap memory.
 * 2. It is NEVER written to localStorage, sessionStorage, cookies, IndexedDB, or WebSQL.
 * 3. It is NEVER logged to console or reflected into URLs.
 * 4. Refresh tokens are strictly HttpOnly and are NEVER stored or accessible in JavaScript.
 * 5. Complete memory clearance is executed on logout or fatal session revocation.
 * 6. Auth epoch increments on every credential mutation, invalidating stale async refresh responses.
 */

let currentAccessToken = null;
let tokenExpiresAt = null;
let authEpoch = 1;

export const tokenStore = {
  /**
   * Retrieves the current authentication epoch generation counter.
   *
   * @returns {number}
   */
  getEpoch() {
    return authEpoch;
  },

  /**
   * Stores the short-lived access JWT in memory with optional expiration tracking.
   * Increments the authentication epoch to invalidate in-flight stale refresh operations.
   *
   * @param {string|null} token - JWT access token
   * @param {number|null} [expiresInSeconds=null] - Token lifetime in seconds (e.g. 900 for 15 min)
   * @returns {number} New epoch number
   */
  setAccessToken(token, expiresInSeconds = null) {
    authEpoch += 1;

    if (typeof token !== 'string' || !token.trim()) {
      currentAccessToken = null;
      tokenExpiresAt = null;
      return authEpoch;
    }

    currentAccessToken = token.trim();

    if (typeof expiresInSeconds === 'number' && expiresInSeconds > 0) {
      tokenExpiresAt = Date.now() + expiresInSeconds * 1000;
    } else {
      tokenExpiresAt = null;
    }

    return authEpoch;
  },

  /**
   * Retrieves the current access JWT from memory.
   *
   * @returns {string|null}
   */
  getAccessToken() {
    return currentAccessToken;
  },

  /**
   * Checks whether an access token is currently stored in memory.
   *
   * @returns {boolean}
   */
  hasAccessToken() {
    return currentAccessToken !== null && currentAccessToken.length > 0;
  },

  /**
   * Checks if the access token has expired according to tracked expiration metadata.
   * Applies a conservative 5-second buffer to preempt race conditions at expiration boundaries.
   *
   * @returns {boolean}
   */
  isTokenExpired() {
    if (!currentAccessToken) return true;
    if (!tokenExpiresAt) return false;
    return Date.now() >= tokenExpiresAt - 5000;
  },

  /**
   * Purges the access token and associated expiration metadata from memory.
   * Increments the authentication epoch to prevent in-flight async operations from restoring state.
   *
   * @returns {number} New epoch number
   */
  clearAccessToken() {
    authEpoch += 1;
    currentAccessToken = null;
    tokenExpiresAt = null;
    return authEpoch;
  },
};

export default tokenStore;
