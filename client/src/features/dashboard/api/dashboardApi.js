import { apiClient } from '../../../lib/api/apiClient.js';

export const dashboardApi = {
  async getDashboard(workspaceId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    return apiClient.get(`/workspaces/${workspaceId}/dashboard`, options);
  },

  async getMyTasks(workspaceId, params = {}, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
        query.set(k, String(v));
      }
    }
    const qs = query.toString();
    return apiClient.get(
      `/workspaces/${workspaceId}/my-tasks${qs ? `?${qs}` : ''}`,
      options
    );
  },
};

export default dashboardApi;
