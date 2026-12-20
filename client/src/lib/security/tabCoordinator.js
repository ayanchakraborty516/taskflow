/**
 * TaskFlow 2.0 — Cross-Tab Authentication Coordinator
 *
 * Security & Concurrency Invariants:
 * 1. Zero sensitive credentials (access tokens, refresh tokens, passwords) are ever broadcast.
 * 2. Communicates strictly via high-level lifecycle events: LOGIN, LOGOUT, SESSION_REVOKED, REFRESH_COMPLETED.
 * 3. Uses BroadcastChannel where supported, with graceful degradation.
 * 4. Uses Web Locks API to coordinate cross-tab refresh mutual exclusion where available.
 * 5. Reassesses session state after acquiring Web Locks to avoid redundant rotations.
 */

const CHANNEL_NAME = 'taskflow_auth_channel';
const LOCK_NAME = 'taskflow_tab_refresh_mutex';

export const AUTH_EVENTS = {
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',
  SESSION_REVOKED: 'SESSION_REVOKED',
  REFRESH_COMPLETED: 'REFRESH_COMPLETED',
  REFRESH_FAILED: 'REFRESH_FAILED',
};

class TabCoordinator {
  constructor() {
    this.tabId = `tab_${Math.random().toString(36).substring(2, 9)}_${Date.now()}`;
    this.channel = null;
    this.listeners = new Set();
    this.generation = 1;

    this._initializeChannel();
  }

  _initializeChannel() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = event => this._handleMessage(event);
      } catch {
        this.channel = null;
      }
    }
  }

  _handleMessage(event) {
    const data = event?.data;
    if (!this._isValidMessage(data)) return;

    // Ignore messages originated by this same tab
    if (data.senderTabId === this.tabId) return;

    if (typeof data.generation === 'number' && data.generation > this.generation) {
      this.generation = data.generation;
    }

    for (const listener of this.listeners) {
      try {
        listener(data);
      } catch {
        // Suppress listener error
      }
    }
  }

  _isValidMessage(data) {
    if (!data || typeof data !== 'object') return false;
    if (!Object.values(AUTH_EVENTS).includes(data.action)) return false;
    if (typeof data.senderTabId !== 'string') return false;
    if (typeof data.timestamp !== 'number') return false;
    return true;
  }

  /**
   * Broadcasts a non-credential auth lifecycle event to other browser tabs.
   *
   * @param {string} action - Value from AUTH_EVENTS
   * @param {Object} [payload={}] - Additional non-sensitive metadata (e.g. userId)
   */
  broadcast(action, payload = {}) {
    if (!Object.values(AUTH_EVENTS).includes(action)) return;

    this.generation += 1;

    const message = {
      action,
      payload,
      senderTabId: this.tabId,
      generation: this.generation,
      timestamp: Date.now(),
    };

    if (this.channel) {
      try {
        this.channel.postMessage(message);
      } catch {
        // Broadcast failed
      }
    }
  }

  /**
   * Subscribes to cross-tab coordination events.
   *
   * @param {Function} listener
   * @returns {Function} Unsubscribe cleanup function
   */
  subscribe(listener) {
    if (typeof listener === 'function') {
      this.listeners.add(listener);
    }
    return () => this.listeners.delete(listener);
  }

  /**
   * Coordinates execution of a refresh across multiple tabs using the Web Locks API if supported.
   * Reassesses token existence immediately after lock acquisition to prevent redundant network calls.
   *
   * @param {Function} refreshFn - Async function performing token rotation
   * @param {Function} tokenCheckFn - Function returning boolean (whether fresh token already exists)
   * @returns {Promise<any>}
   */
  async withRefreshLock(refreshFn, tokenCheckFn = () => false) {
    if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
      return navigator.locks.request(LOCK_NAME, async () => {
        // Reassess session state: another tab may have refreshed while we waited for the lock
        if (tokenCheckFn()) {
          return null;
        }
        return await refreshFn();
      });
    }

    // Fallback when Web Locks is not available
    if (tokenCheckFn()) {
      return null;
    }
    return await refreshFn();
  }

  /**
   * Closes the channel and purges all listeners.
   */
  destroy() {
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // Suppress error
      }
      this.channel = null;
    }
    this.listeners.clear();
  }
}

export const tabCoordinator = new TabCoordinator();
export default tabCoordinator;
