/**
 * TaskFlow 2.0 — Authentication API Service
 *
 * Implements strict, type-safe wrappers for the 9 verified backend endpoints:
 * 1. POST /api/v1/auth/register
 * 2. POST /api/v1/auth/login
 * 3. POST /api/v1/auth/refresh
 * 4. POST /api/v1/auth/logout
 * 5. POST /api/v1/auth/logout-all
 * 6. GET  /api/v1/auth/me
 * 7. POST /api/v1/auth/forgot-password
 * 8. POST /api/v1/auth/reset-password
 * 9. POST /api/v1/auth/change-password
 */

import { apiClient } from '../../../lib/api/apiClient.js';
import { tokenStore } from '../../../lib/security/tokenStore.js';

export const authApi = {
  /**
   * Registers a new user account.
   * Maps both displayName and name to the backend expected field displayName.
   *
   * @param {Object} payload - { email, displayName, name, password }
   * @returns {Promise<Object>} Public user DTO
   */
  async register({ email, displayName, name, password }) {
    return apiClient.post('/auth/register', {
      email,
      displayName: displayName || name,
      password,
    });
  },

  /**
   * Authenticates user credentials, sets in-memory access token, and establishes session.
   *
   * @param {Object} payload - { email, password }
   * @returns {Promise<{ accessToken: string, expiresIn: number, user: Object }>}
   */
  async login({ email, password }) {
    const result = await apiClient.post('/auth/login', {
      email,
      password,
    });

    if (result?.accessToken) {
      tokenStore.setAccessToken(result.accessToken, result.expiresIn);
    }

    return result;
  },

  /**
   * Executes or joins the single-flight token rotation flow via HttpOnly cookie.
   *
   * @returns {Promise<string>} Fresh access token
   */
  async refresh() {
    return apiClient.executeSingleFlightRefresh();
  },

  /**
   * Logs out the current device session and clears in-memory credentials.
   *
   * @returns {Promise<{ message: string }>}
   */
  async logout() {
    try {
      return await apiClient.post('/auth/logout', {});
    } finally {
      tokenStore.clearAccessToken();
    }
  },

  /**
   * Revokes all active sessions owned by the authenticated user across all devices.
   *
   * @returns {Promise<{ message: string }>}
   */
  async logoutAll() {
    try {
      return await apiClient.post('/auth/logout-all', {});
    } finally {
      tokenStore.clearAccessToken();
    }
  },

  /**
   * Hydrates the authenticated user profile and verifies active session state.
   *
   * @returns {Promise<{ user: Object }>}
   */
  async getMe() {
    return apiClient.get('/auth/me');
  },

  /**
   * Dispatches a password reset link to the specified email address (fails open / anti-enumeration).
   *
   * @param {Object} payload - { email }
   * @returns {Promise<{ message: string }>}
   */
  async forgotPassword({ email }) {
    return apiClient.post('/auth/forgot-password', { email });
  },

  /**
   * Executes a password reset using a raw 43-character token and new password.
   * Maps both password and newPassword to the backend expected field password.
   *
   * @param {Object} payload - { token, password, newPassword }
   * @returns {Promise<{ message: string }>}
   */
  async resetPassword({ token, password, newPassword }) {
    return apiClient.post('/auth/reset-password', {
      token,
      password: password || newPassword,
    });
  },

  /**
   * Authenticated password change. Invariant: automatically clears local access token.
   *
   * @param {Object} payload - { currentPassword, newPassword }
   * @returns {Promise<{ message: string }>}
   */
  async changePassword({ currentPassword, newPassword }) {
    const result = await apiClient.post('/auth/change-password', {
      currentPassword,
      newPassword,
    });
    tokenStore.clearAccessToken();
    return result;
  },
};

export default authApi;
