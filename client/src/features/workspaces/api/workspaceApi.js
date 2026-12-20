/**
 * TaskFlow 2.0 — Workspace API Service
 *
 * Implements strict, type-safe API wrappers for workspace backend endpoints:
 * 1. POST   /api/v1/workspaces                               - Create workspace
 * 2. GET    /api/v1/workspaces                               - List user workspaces
 * 3. GET    /api/v1/workspaces/:workspaceId                  - Get workspace details
 * 4. PATCH  /api/v1/workspaces/:workspaceId                  - Update workspace metadata (name)
 * 5. GET    /api/v1/workspaces/:workspaceId/members          - List workspace members
 * 6. POST   /api/v1/workspaces/:workspaceId/invitations      - Issue invitation
 * 7. GET    /api/v1/workspaces/:workspaceId/invitations      - List pending invitations
 * 8. DELETE /api/v1/workspaces/:workspaceId/invitations/:invId - Revoke invitation
 * 9. POST   /api/v1/workspaces/invitations/accept            - Accept invitation
 * 10. POST  /api/v1/workspaces/invitations/decline           - Decline invitation
 * 11. PATCH /api/v1/workspaces/:workspaceId/members/:userId  - Update member role
 * 12. DELETE /api/v1/workspaces/:workspaceId/members/:userId - Remove member
 * 13. POST  /api/v1/workspaces/:workspaceId/leave            - Leave workspace
 * 14. POST  /api/v1/workspaces/:workspaceId/transfer-ownership - Transfer ownership
 */

import { apiClient } from '../../../lib/api/apiClient.js';

export const workspaceApi = {
  /**
   * Creates a new workspace and sets creator as OWNER.
   *
   * @param {Object} payload - { name: string, slug: string }
   * @param {Object} [options] - Optional RequestInit options (e.g. signal)
   * @returns {Promise<Object>} Created workspace entity
   */
  async createWorkspace({ name, slug }, options = {}) {
    const response = await apiClient.post(
      '/workspaces',
      {
        name: typeof name === 'string' ? name.trim() : name,
        slug: typeof slug === 'string' ? slug.trim().toLowerCase() : slug,
      },
      options
    );
    return response?.workspace || response;
  },

  /**
   * Lists all workspaces where authenticated user is an active member.
   *
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Array<Object>>} Array of workspace entities
   */
  async getMyWorkspaces(options = {}) {
    const response = await apiClient.get('/workspaces', options);
    return response?.workspaces || (Array.isArray(response) ? response : []);
  },

  /**
   * Retrieves full details for a single workspace by ID.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Workspace details entity
   */
  async getWorkspace(workspaceId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.get(`/workspaces/${workspaceId}`, options);
    return response?.workspace || response;
  },

  /**
   * Updates workspace metadata (name only).
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} payload - { name: string }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Updated workspace entity
   */
  async updateWorkspace(workspaceId, { name }, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.patch(
      `/workspaces/${workspaceId}`,
      {
        name: typeof name === 'string' ? name.trim() : name,
      },
      options
    );
    return response?.workspace || response;
  },

  /**
   * Lists all members of a workspace.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Array<Object>>} Array of member entities
   */
  async getWorkspaceMembers(workspaceId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.get(`/workspaces/${workspaceId}/members`, options);
    return response?.members || (Array.isArray(response) ? response : []);
  },

  /**
   * Issues a workspace invitation by email and role.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} payload - { email: string, role: string }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ invitation: Object, emailDelivered: boolean }>}
   */
  async inviteMember(workspaceId, { email, role }, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.post(
      `/workspaces/${workspaceId}/invitations`,
      {
        email: typeof email === 'string' ? email.trim().toLowerCase() : email,
        role,
      },
      options
    );
    return response;
  },

  /**
   * Lists all pending invitations for a workspace.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Array<Object>>} Array of invitation entities
   */
  async getInvitations(workspaceId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.get(
      `/workspaces/${workspaceId}/invitations`,
      options
    );
    return response?.invitations || (Array.isArray(response) ? response : []);
  },

  /**
   * Revokes a pending workspace invitation.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} invitationId - Invitation UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Revoked invitation entity
   */
  async revokeInvitation(workspaceId, invitationId, options = {}) {
    if (!workspaceId || !invitationId) {
      throw new Error('Workspace ID and Invitation ID are required.');
    }
    const response = await apiClient.delete(
      `/workspaces/${workspaceId}/invitations/${invitationId}`,
      options
    );
    return response?.invitation || response;
  },

  /**
   * Accepts a workspace invitation using raw token.
   *
   * @param {string} token - Raw CSPRNG invitation token
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ workspace: Object, invitation: Object }>}
   */
  async acceptInvitation(token, options = {}) {
    if (!token) {
      throw new Error('Invitation token is required.');
    }
    const response = await apiClient.post(
      '/workspaces/invitations/accept',
      {
        token: typeof token === 'string' ? token.trim() : token,
      },
      options
    );
    return response;
  },

  /**
   * Declines a workspace invitation using raw token.
   *
   * @param {string} token - Raw CSPRNG invitation token
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Declined invitation entity
   */
  async declineInvitation(token, options = {}) {
    if (!token) {
      throw new Error('Invitation token is required.');
    }
    const response = await apiClient.post(
      '/workspaces/invitations/decline',
      {
        token: typeof token === 'string' ? token.trim() : token,
      },
      options
    );
    return response?.invitation || response;
  },

  /**
   * Updates a member's role in the workspace.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} userId - Target user UUID
   * @param {string} role - New role (ADMIN, MEMBER, VIEWER)
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Updated member entity
   */
  async updateMemberRole(workspaceId, userId, role, options = {}) {
    if (!workspaceId || !userId) {
      throw new Error('Workspace ID and User ID are required.');
    }
    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/members/${userId}`,
      { role },
      options
    );
    return response?.member || response;
  },

  /**
   * Removes a member from the workspace.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} userId - Target user UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ memberId: string, removed: boolean }>}
   */
  async removeMember(workspaceId, userId, options = {}) {
    if (!workspaceId || !userId) {
      throw new Error('Workspace ID and User ID are required.');
    }
    const response = await apiClient.delete(
      `/workspaces/${workspaceId}/members/${userId}`,
      options
    );
    return response;
  },

  /**
   * Leaves a workspace voluntarily.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ workspaceId: string, left: boolean }>}
   */
  async leaveWorkspace(workspaceId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    const response = await apiClient.post(
      `/workspaces/${workspaceId}/leave`,
      {},
      options
    );
    return response;
  },

  /**
   * Transfers workspace ownership to an active member and demotes caller.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} payload - { targetUserId: string, demoteToRole: string }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ target: Object, actor: Object }>}
   */
  async transferOwnership(
    workspaceId,
    { targetUserId, demoteToRole = 'ADMIN' },
    options = {}
  ) {
    if (!workspaceId || !targetUserId) {
      throw new Error('Workspace ID and Target User ID are required.');
    }
    const response = await apiClient.post(
      `/workspaces/${workspaceId}/transfer-ownership`,
      {
        targetUserId,
        demoteToRole,
      },
      options
    );
    return response;
  },
};

export default workspaceApi;
