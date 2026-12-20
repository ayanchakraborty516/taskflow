/**
 * TaskFlow 2.0 — Pending Invitation Volatile In-Memory Store
 *
 * Security Invariants:
 * 1. Stored strictly in volatile JavaScript heap memory.
 * 2. NEVER persisted to localStorage or sessionStorage.
 * 3. NEVER written to browser history state or URL query strings.
 * 4. Token format: 64 hexadecimal characters (32 random bytes).
 * 5. Volatile state survives client-side SPA navigation between /invitations, /login, and /register.
 * 6. Hard browser reloads wipe memory cleanly; users are prompted to reopen the email link.
 */

/**
 * TaskFlow 2.0 — Pending Invitation Volatile In-Memory Store
 *
 * Security Invariants:
 * 1. Stored strictly in volatile JavaScript heap memory.
 * 2. NEVER persisted to localStorage or sessionStorage.
 * 3. NEVER written to browser history state or URL query strings.
 * 4. Token format: 64 hexadecimal characters (32 random bytes).
 * 5. Volatile state survives client-side SPA navigation between /invitations, /login, and /register.
 * 6. Hard browser reloads wipe memory cleanly; users are prompted to reopen the email link.
 * 7. In-memory TTL safeguard: 15 minutes max heap retention (separate from backend 7-day expiration).
 */

export const MEMORY_TTL_MS = 15 * 60 * 1000; // 15 minutes

let memoryToken = null;
let capturedAt = null;

export const pendingInvitationStore = {
  /**
   * Sets the pending invitation token in memory with timestamp.
   *
   * @param {string} token - Raw 64-character hex token
   * @param {number} [timestamp] - Optional injection timestamp for testing
   */
  setToken(token, timestamp = Date.now()) {
    if (typeof token === 'string' && token.trim()) {
      memoryToken = token.trim();
      capturedAt = timestamp;
    }
  },

  /**
   * Checks whether the current in-memory token has exceeded the 15-minute volatile TTL.
   *
   * @param {number} [now] - Current timestamp
   * @returns {boolean}
   */
  isExpired(now = Date.now()) {
    if (!memoryToken || !capturedAt) return false;
    return now - capturedAt > MEMORY_TTL_MS;
  },

  /**
   * Retrieves the current in-memory token if not expired.
   *
   * @param {number} [now]
   * @returns {string|null}
   */
  getToken(now = Date.now()) {
    if (this.isExpired(now)) {
      this.clearToken();
      return null;
    }
    return memoryToken;
  },

  /**
   * Checks whether a valid, non-expired pending token exists in memory.
   *
   * @param {number} [now]
   * @returns {boolean}
   */
  hasToken(now = Date.now()) {
    return Boolean(this.getToken(now));
  },

  /**
   * Validates token format (64 hex characters or between 32 and 128 chars).
   *
   * @param {string} [token]
   * @returns {boolean}
   */
  isValidTokenFormat(token = memoryToken) {
    if (typeof token !== 'string') return false;
    const trimmed = token.trim();
    // 64 hex characters or standard 32-128 hex string
    return /^[a-f0-9]{32,128}$/i.test(trimmed);
  },

  /**
   * Clears the in-memory token and timestamp.
   */
  clearToken() {
    memoryToken = null;
    capturedAt = null;
  },
};

export default pendingInvitationStore;
