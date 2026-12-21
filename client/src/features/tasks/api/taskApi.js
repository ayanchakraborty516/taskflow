/**
 * TaskFlow 2.0 — Task API Service
 *
 * Implements strict, type-safe API wrappers for all backend task endpoints:
 *
 * TASK CORE:
 * 1.  POST   /api/v1/workspaces/:wsId/projects/:pId/tasks                      - Create task
 * 2.  GET    /api/v1/workspaces/:wsId/projects/:pId/tasks                      - List tasks with query/pagination
 * 3.  GET    /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId              - Retrieve task details
 * 4.  PATCH  /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId              - Update task properties
 * 5.  PATCH  /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/reorder      - Atomic reorder & status transition
 *
 * ACTIVITIES:
 * 6.  GET    /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/activities   - List task activity timeline
 *
 * ASSIGNEES:
 * 7.  GET    /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/assignees    - List task assignees
 * 8.  POST   /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/assignees    - Assign user to task
 * 9.  DELETE /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/assignees/:uId- Remove assignee
 *
 * SUBTASKS:
 * 10. GET    /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/subtasks     - List subtasks
 * 11. POST   /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/subtasks     - Create subtask
 * 12. PATCH  /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/subtasks/:sId- Update subtask
 * 13. DELETE /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/subtasks/:sId- Delete subtask
 *
 * COMMENTS:
 * 14. GET    /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/comments     - List comments with pagination
 * 15. POST   /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/comments     - Post new comment
 * 16. PATCH  /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/comments/:cId- Edit comment (15m window)
 * 17. DELETE /api/v1/workspaces/:wsId/projects/:pId/tasks/:taskId/comments/:cId- Delete comment
 */

import { apiClient } from '../../../lib/api/apiClient.js';

export const taskApi = {
  // ============================================================================
  // Task Core
  // ============================================================================

  async createTask(
    workspaceId,
    projectId,
    { title, description, priority, dueDate },
    options = {}
  ) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');

    const payload = {
      title: typeof title === 'string' ? title.trim() : title,
    };

    if (description !== undefined) {
      payload.description =
        typeof description === 'string' ? description.trim() : description;
    }
    if (priority !== undefined) {
      payload.priority = priority;
    }
    if (dueDate !== undefined) {
      payload.dueDate = dueDate;
    }

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks`,
      payload,
      options
    );
    return response?.task || response;
  },

  async listTasks(workspaceId, projectId, query = {}, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');

    const params = new URLSearchParams();
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit));
    if (query.status && query.status !== 'ALL') params.append('status', query.status);
    if (query.priority && query.priority !== 'ALL')
      params.append('priority', query.priority);
    if (query.search?.trim()) params.append('search', query.search.trim());
    if (query.sortBy) params.append('sortBy', query.sortBy);
    if (query.sortOrder) params.append('sortOrder', query.sortOrder);

    const qs = params.toString();
    const endpoint = `/workspaces/${workspaceId}/projects/${projectId}/tasks${qs ? `?${qs}` : ''}`;
    const response = await apiClient.get(endpoint, options);

    if (Array.isArray(response)) {
      return { tasks: response, pagination: {} };
    }
    return {
      tasks: response?.tasks || [],
      pagination: response?.pagination || {},
    };
  },

  async getTask(workspaceId, projectId, taskId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const response = await apiClient.get(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`,
      options
    );
    return response?.task || response;
  },

  async updateTask(workspaceId, projectId, taskId, payload = {}, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const body = {};
    if (payload.title !== undefined) {
      body.title =
        typeof payload.title === 'string' ? payload.title.trim() : payload.title;
    }
    if (payload.description !== undefined) {
      body.description =
        typeof payload.description === 'string'
          ? payload.description.trim()
          : payload.description;
    }
    if (payload.status !== undefined) {
      body.status = payload.status;
    }
    if (payload.priority !== undefined) {
      body.priority = payload.priority;
    }
    if (payload.dueDate !== undefined) {
      body.dueDate = payload.dueDate;
    }

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`,
      body,
      options
    );
    return response?.task || response;
  },

  async reorderTask(
    workspaceId,
    projectId,
    taskId,
    { targetStatus, afterTaskId },
    options = {}
  ) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const payload = {};
    if (targetStatus !== undefined) payload.targetStatus = targetStatus;
    if (afterTaskId !== undefined) payload.afterTaskId = afterTaskId;

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/reorder`,
      payload,
      options
    );
    return response?.task || response;
  },

  // ============================================================================
  // Activities
  // ============================================================================

  async listTaskActivities(workspaceId, projectId, taskId, query = {}, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const params = new URLSearchParams();
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit));

    const qs = params.toString();
    const endpoint = `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/activities${
      qs ? `?${qs}` : ''
    }`;
    const response = await apiClient.get(endpoint, options);

    if (Array.isArray(response)) {
      return { activities: response, pagination: {} };
    }
    return {
      activities: response?.activities || [],
      pagination: response?.pagination || {},
    };
  },

  // ============================================================================
  // Assignees
  // ============================================================================

  async listTaskAssignees(workspaceId, projectId, taskId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const response = await apiClient.get(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/assignees`,
      options
    );
    return response?.assignees || (Array.isArray(response) ? response : []);
  },

  async assignTaskUser(workspaceId, projectId, taskId, userId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!userId) throw new Error('User ID is required.');

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/assignees`,
      { userId },
      options
    );
    return response?.assignee || response;
  },

  async unassignTaskUser(workspaceId, projectId, taskId, userId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!userId) throw new Error('User ID is required.');

    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/assignees/${userId}`,
      options
    );
  },

  // ============================================================================
  // Subtasks
  // ============================================================================

  async listSubtasks(workspaceId, projectId, taskId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const response = await apiClient.get(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/subtasks`,
      options
    );
    return response?.subtasks || (Array.isArray(response) ? response : []);
  },

  async createSubtask(workspaceId, projectId, taskId, { title }, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const payload = {
      title: typeof title === 'string' ? title.trim() : title,
    };

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/subtasks`,
      payload,
      options
    );
    return response?.subtask || response;
  },

  async updateSubtask(
    workspaceId,
    projectId,
    taskId,
    subtaskId,
    { title, isCompleted },
    options = {}
  ) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!subtaskId) throw new Error('Subtask ID is required.');

    const payload = {};
    if (title !== undefined) {
      payload.title = typeof title === 'string' ? title.trim() : title;
    }
    if (isCompleted !== undefined) {
      payload.isCompleted = Boolean(isCompleted);
    }

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/subtasks/${subtaskId}`,
      payload,
      options
    );
    return response?.subtask || response;
  },

  async deleteSubtask(workspaceId, projectId, taskId, subtaskId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!subtaskId) throw new Error('Subtask ID is required.');

    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/subtasks/${subtaskId}`,
      options
    );
  },

  // ============================================================================
  // Comments
  // ============================================================================

  async listComments(workspaceId, projectId, taskId, query = {}, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const params = new URLSearchParams();
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit));

    const qs = params.toString();
    const endpoint = `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/comments${
      qs ? `?${qs}` : ''
    }`;
    const response = await apiClient.get(endpoint, options);

    if (Array.isArray(response)) {
      return { comments: response, pagination: {} };
    }
    return {
      comments: response?.comments || [],
      pagination: response?.pagination || {},
    };
  },

  async createComment(workspaceId, projectId, taskId, { content }, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    const payload = {
      content: typeof content === 'string' ? content.trim() : content,
    };

    const response = await apiClient.post(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/comments`,
      payload,
      options
    );
    return response?.comment || response;
  },

  async updateComment(
    workspaceId,
    projectId,
    taskId,
    commentId,
    { content },
    options = {}
  ) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!commentId) throw new Error('Comment ID is required.');

    const payload = {
      content: typeof content === 'string' ? content.trim() : content,
    };

    const response = await apiClient.patch(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
      payload,
      options
    );
    return response?.comment || response;
  },

  async deleteComment(workspaceId, projectId, taskId, commentId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');
    if (!commentId) throw new Error('Comment ID is required.');

    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
      options
    );
  },

  async deleteTask(workspaceId, projectId, taskId, options = {}) {
    if (!workspaceId) throw new Error('Workspace ID is required.');
    if (!projectId) throw new Error('Project ID is required.');
    if (!taskId) throw new Error('Task ID is required.');

    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`,
      options
    );
  },

  // ============================================================================
  // Attachments
  // ============================================================================

  async listAttachments(workspaceId, projectId, taskId, options = {}) {
    if (!workspaceId || !projectId || !taskId) {
      throw new Error('Workspace, Project, and Task IDs are required.');
    }
    const res = await apiClient.get(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments`,
      options
    );
    return Array.isArray(res) ? res : res?.attachments || [];
  },

  async uploadAttachment(workspaceId, projectId, taskId, file, options = {}) {
    if (!workspaceId || !projectId || !taskId || !file) {
      throw new Error('Workspace, Project, Task IDs, and file are required.');
    }
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.upload(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments`,
      formData,
      options
    );
  },

  async downloadAttachment(workspaceId, projectId, taskId, attachmentId, options = {}) {
    return apiClient.downloadBlob(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments/${attachmentId}/download`,
      options
    );
  },

  async deleteAttachment(workspaceId, projectId, taskId, attachmentId, options = {}) {
    return apiClient.delete(
      `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/attachments/${attachmentId}`,
      options
    );
  },

  // ============================================================================
  // Method Aliases
  // ============================================================================

  getTasks(...args) {
    return this.listTasks(...args);
  },
  getActivities(...args) {
    return this.listTaskActivities(...args);
  },
  getAssignees(...args) {
    return this.listTaskAssignees(...args);
  },
  assignUser(...args) {
    return this.assignTaskUser(...args);
  },
  removeAssignee(...args) {
    return this.unassignTaskUser(...args);
  },
  getSubtasks(...args) {
    return this.listSubtasks(...args);
  },
  getComments(...args) {
    return this.listComments(...args);
  },
};

export default taskApi;
