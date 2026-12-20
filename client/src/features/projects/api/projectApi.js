/**
 * TaskFlow 2.0 — Project API Service
 *
 * Implements strict, type-safe API wrappers for project backend endpoints:
 * 1.  POST   /api/v1/workspaces/:workspaceId/projects                     - Create project
 * 2.  GET    /api/v1/workspaces/:workspaceId/projects                     - List workspace projects
 * 3.  GET    /api/v1/workspaces/:workspaceId/projects/:projectId          - Get project details
 * 4.  PATCH  /api/v1/workspaces/:workspaceId/projects/:projectId          - Update project metadata (name, description)
 * 5.  PATCH  /api/v1/workspaces/:workspaceId/projects/:projectId/status   - Update project status (ACTIVE, COMPLETED, ARCHIVED)
 * 6.  GET    /api/v1/workspaces/:workspaceId/projects/:projectId/members  - List project members
 * 7.  POST   /api/v1/workspaces/:workspaceId/projects/:projectId/members  - Add project member
 * 8.  PATCH  /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId - Update member role
 * 9.  DELETE /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId - Remove member
 * 10. POST   /api/v1/workspaces/:workspaceId/projects/:projectId/leave    - Leave project
 */

import { apiClient } from '../../../lib/api/apiClient.js';

export const projectApi = {
  /**
   * Creates a new project in the specified workspace.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} payload - { name: string, key: string, description?: string }
   * @param {Object} [options] - Optional RequestInit options (e.g. signal)
   * @returns {Promise<Object>} Created project entity
   */
  async createProject(workspaceId, { name, key, description }, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }

    const payload = {
      name: typeof name === 'string' ? name.trim() : name,
      key: typeof key === 'string' ? key.trim().toUpperCase() : key,
    };

    if (description !== undefined && description !== null) {
      payload.description =
        typeof description === 'string' ? description.trim() : description;
    }

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects`,
      payload,
      options
    );
    return response?.project || response;
  },

  /**
   * Lists projects scoped to a workspace with optional status filter and pagination.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {Object} [query={}] - { status?: 'ACTIVE'|'COMPLETED'|'ARCHIVED', page?: number, limit?: number }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ projects: Array<Object>, pagination: Object }>}
   */
  async getProjects(workspaceId, query = {}, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }

    const params = new URLSearchParams();
    if (query.status && query.status !== 'ALL') {
      params.append('status', query.status);
    }
    if (query.page) {
      params.append('page', String(query.page));
    }
    if (query.limit) {
      params.append('limit', String(query.limit));
    }

    const qs = params.toString();
    const endpoint = `/workspaces/${workspaceId}/projects${qs ? `?${qs}` : ''}`;
    const response = await apiClient.get(endpoint, options);

    if (Array.isArray(response)) {
      return { projects: response, pagination: {} };
    }
    return {
      projects: response?.projects || [],
      pagination: response?.pagination || {},
    };
  },

  /**
   * Retrieves full details for a single project by ID.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Project details entity
   */
  async getProject(workspaceId, projectId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }

    const response = await apiClient.get(
      `/workspaces/${workspaceId}/projects/${projectId}`,
      options
    );
    return response?.project || response;
  },

  /**
   * Updates project metadata (name and/or description).
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {Object} payload - { name?: string, description?: string }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Updated project entity
   */
  async updateProject(workspaceId, projectId, payload = {}, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }

    const body = {};
    if (payload.name !== undefined) {
      body.name = typeof payload.name === 'string' ? payload.name.trim() : payload.name;
    }
    if (payload.description !== undefined) {
      body.description =
        typeof payload.description === 'string'
          ? payload.description.trim()
          : payload.description;
    }

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}`,
      body,
      options
    );
    return response?.project || response;
  },

  /**
   * Updates project lifecycle status (ACTIVE, COMPLETED, ARCHIVED).
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {string} status - Target status ('ACTIVE'|'COMPLETED'|'ARCHIVED')
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Updated project entity
   */
  async updateProjectStatus(workspaceId, projectId, status, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }
    if (!status) {
      throw new Error('Project status is required.');
    }

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/status`,
      { status },
      options
    );
    return response?.project || response;
  },

  /**
   * Lists all members of a project.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {Object} [query={}] - Optional pagination query
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<{ members: Array<Object>, pagination: Object }>}
   */
  async getProjectMembers(workspaceId, projectId, query = {}, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }

    const params = new URLSearchParams();
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit));

    const qs = params.toString();
    const endpoint = `/workspaces/${workspaceId}/projects/${projectId}/members${
      qs ? `?${qs}` : ''
    }`;
    const response = await apiClient.get(endpoint, options);

    if (Array.isArray(response)) {
      return { members: response, pagination: {} };
    }
    return {
      members: response?.members || [],
      pagination: response?.pagination || {},
    };
  },

  /**
   * Adds a workspace member to a project with a specific role.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {Object} payload - { userId: string, role: 'LEAD'|'CONTRIBUTOR'|'VIEWER' }
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Created project member entity
   */
  async addProjectMember(
    workspaceId,
    projectId,
    { userId, role = 'CONTRIBUTOR' },
    options = {}
  ) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }
    if (!userId) {
      throw new Error('User ID is required.');
    }

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/members`,
      { userId, role },
      options
    );
    return response?.member || response;
  },

  /**
   * Updates an existing project member's role.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {string} userId - User UUID
   * @param {string} role - 'LEAD'|'CONTRIBUTOR'|'VIEWER'
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Updated project member entity
   */
  async updateProjectMemberRole(workspaceId, projectId, userId, role, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }
    if (!userId) {
      throw new Error('User ID is required.');
    }
    if (!role) {
      throw new Error('Role is required.');
    }

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/members/${userId}`,
      { role },
      options
    );
    return response?.member || response;
  },

  /**
   * Removes a member from a project.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {string} userId - User UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Response confirmation
   */
  async removeProjectMember(workspaceId, projectId, userId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }
    if (!userId) {
      throw new Error('User ID is required.');
    }

    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/members/${userId}`,
      options
    );
  },

  /**
   * Allows the authenticated user to leave a project.
   *
   * @param {string} workspaceId - Workspace UUID
   * @param {string} projectId - Project UUID
   * @param {Object} [options] - Optional RequestInit options
   * @returns {Promise<Object>} Response confirmation
   */
  async leaveProject(workspaceId, projectId, options = {}) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required.');
    }
    if (!projectId) {
      throw new Error('Project ID is required.');
    }

    return apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/leave`,
      {},
      options
    );
  },
};

export default projectApi;
