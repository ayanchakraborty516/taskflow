import { apiClient } from '../../../lib/api/apiClient.js';

export const notificationApi = {
  async listNotifications(
    workspaceId,
    { unreadOnly = false, limit = 30 } = {},
    options = {}
  ) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    const query = new URLSearchParams({ limit: String(limit) });
    if (unreadOnly) query.set('unreadOnly', 'true');
    return apiClient.get(
      `/workspaces/${workspaceId}/notifications?${query.toString()}`,
      options
    );
  },

  async markAsRead(workspaceId, notificationId, options = {}) {
    if (!workspaceId || !notificationId) {
      throw new Error('Workspace and notification IDs are required.');
    }
    return apiClient.patch(
      `/workspaces/${workspaceId}/notifications/${notificationId}/read`,
      {},
      options
    );
  },

  async markAllAsRead(workspaceId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    return apiClient.post(
      `/workspaces/${workspaceId}/notifications/read-all`,
      {},
      options
    );
  },
};

export default notificationApi;
