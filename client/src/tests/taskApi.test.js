import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { taskApi } from '../features/tasks/api/taskApi.js';
import { apiClient } from '../lib/api/apiClient.js';

describe('taskApi: Task API Client Service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const wsId = 'ws-100';
  const pId = 'proj-200';
  const tId = 'task-300';

  describe('Task Core Endpoints', () => {
    it('1. createTask sends trimmed title, description, priority, dueDate to POST /workspaces/:wsId/projects/:pId/tasks', async () => {
      const mockTask = {
        id: tId,
        key: 'PROJ-1',
        title: 'Build UI',
        description: 'Implement frontend',
        priority: 'HIGH',
        status: 'TODO',
      };

      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        task: mockTask,
      });

      const result = await taskApi.createTask(wsId, pId, {
        title: '  Build UI  ',
        description: '  Implement frontend  ',
        priority: 'HIGH',
        dueDate: '2026-12-01T00:00:00.000Z',
      });

      expect(postSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks`,
        {
          title: 'Build UI',
          description: 'Implement frontend',
          priority: 'HIGH',
          dueDate: '2026-12-01T00:00:00.000Z',
        },
        {}
      );
      expect(result).toEqual(mockTask);
    });

    it('2. createTask validates workspaceId and projectId presence', async () => {
      await expect(taskApi.createTask(null, pId, { title: 'Test' })).rejects.toThrow(
        'Workspace ID is required.'
      );
      await expect(taskApi.createTask(wsId, null, { title: 'Test' })).rejects.toThrow(
        'Project ID is required.'
      );
    });

    it('3. listTasks combines search, filters and pagination, omitting blank searches', async () => {
      const mockList = [{ id: 't-1', title: 'Task 1' }];
      const mockPagination = { page: 1, limit: 50, total: 1, totalPages: 1 };

      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
        tasks: mockList,
        pagination: mockPagination,
      });

      const result = await taskApi.listTasks(wsId, pId, {
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        search: '  A&B #3  ',
        page: 2,
        limit: 25,
      });

      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks?page=2&limit=25&status=IN_PROGRESS&priority=URGENT&search=A%26B+%233`,
        {}
      );
      expect(result.tasks).toEqual(mockList);
      expect(result.pagination).toEqual(mockPagination);

      // Verify alias getTasks
      const aliasResult = await taskApi.getTasks(wsId, pId, {
        status: 'IN_PROGRESS',
        search: '  ',
      });
      expect(getSpy).toHaveBeenLastCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks?status=IN_PROGRESS`,
        {}
      );
      expect(aliasResult.tasks).toEqual(mockList);
    });

    it('4. getTask sends GET /workspaces/:wsId/projects/:pId/tasks/:taskId', async () => {
      const mockTask = { id: tId, title: 'Single Task' };
      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        task: mockTask,
      });

      const result = await taskApi.getTask(wsId, pId, tId);
      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}`,
        {}
      );
      expect(result).toEqual(mockTask);
    });

    it('5. updateTask sends PATCH with trimmed fields', async () => {
      const mockUpdated = { id: tId, title: 'Updated Title' };
      const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        task: mockUpdated,
      });

      const result = await taskApi.updateTask(wsId, pId, tId, {
        title: '  Updated Title  ',
        status: 'DONE',
      });

      expect(patchSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}`,
        { title: 'Updated Title', status: 'DONE' },
        {}
      );
      expect(result).toEqual(mockUpdated);
    });

    it('6. reorderTask sends PATCH with targetStatus and afterTaskId', async () => {
      const mockReordered = { id: tId, status: 'IN_PROGRESS', position: 2000 };
      const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        task: mockReordered,
      });

      const result = await taskApi.reorderTask(wsId, pId, tId, {
        targetStatus: 'IN_PROGRESS',
        afterTaskId: 'prev-task-id',
      });

      expect(patchSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/reorder`,
        { targetStatus: 'IN_PROGRESS', afterTaskId: 'prev-task-id' },
        {}
      );
      expect(result).toEqual(mockReordered);
    });
  });

  describe('Activities Endpoints', () => {
    it('7. getActivities sends GET /activities and returns activities array', async () => {
      const mockActivities = [{ id: 'act-1', eventType: 'TASK_CREATED' }];
      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        activities: mockActivities,
      });

      const result = await taskApi.getActivities(wsId, pId, tId);
      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/activities`,
        {}
      );
      expect(result.activities).toEqual(mockActivities);
    });
  });

  describe('Assignees Endpoints', () => {
    it('8. getAssignees sends GET /assignees and returns assignees array', async () => {
      const mockAssignees = [
        { id: 'asgn-1', userId: 'u-1', user: { displayName: 'Alice' } },
      ];
      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        assignees: mockAssignees,
      });

      const result = await taskApi.getAssignees(wsId, pId, tId);
      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/assignees`,
        {}
      );
      expect(result).toEqual(mockAssignees);
    });

    it('9. assignUser sends POST /assignees with userId', async () => {
      const mockAssignee = { id: 'asgn-1', userId: 'u-2' };
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        assignee: mockAssignee,
      });

      const result = await taskApi.assignUser(wsId, pId, tId, 'u-2');
      expect(postSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/assignees`,
        { userId: 'u-2' },
        {}
      );
      expect(result).toEqual(mockAssignee);
    });

    it('10. removeAssignee sends DELETE /assignees/:userId', async () => {
      const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({
        success: true,
      });

      const result = await taskApi.removeAssignee(wsId, pId, tId, 'u-2');
      expect(deleteSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/assignees/u-2`,
        {}
      );
      expect(result.success).toBe(true);
    });
  });

  describe('Subtasks Endpoints', () => {
    it('11. getSubtasks sends GET /subtasks and returns subtasks array', async () => {
      const mockSubtasks = [{ id: 'st-1', title: 'Write tests', isCompleted: false }];
      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        subtasks: mockSubtasks,
      });

      const result = await taskApi.getSubtasks(wsId, pId, tId);
      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/subtasks`,
        {}
      );
      expect(result).toEqual(mockSubtasks);
    });

    it('12. createSubtask sends POST /subtasks with trimmed title', async () => {
      const mockSubtask = { id: 'st-1', title: 'New Subtask', isCompleted: false };
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        subtask: mockSubtask,
      });

      const result = await taskApi.createSubtask(wsId, pId, tId, {
        title: '  New Subtask  ',
      });
      expect(postSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/subtasks`,
        { title: 'New Subtask' },
        {}
      );
      expect(result).toEqual(mockSubtask);
    });

    it('13. updateSubtask sends PATCH /subtasks/:subtaskId with title and isCompleted', async () => {
      const mockUpdated = { id: 'st-1', title: 'Updated Subtask', isCompleted: true };
      const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        subtask: mockUpdated,
      });

      const result = await taskApi.updateSubtask(wsId, pId, tId, 'st-1', {
        title: '  Updated Subtask  ',
        isCompleted: true,
      });
      expect(patchSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/subtasks/st-1`,
        { title: 'Updated Subtask', isCompleted: true },
        {}
      );
      expect(result).toEqual(mockUpdated);
    });

    it('14. deleteSubtask sends DELETE /subtasks/:subtaskId', async () => {
      const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({
        success: true,
      });

      const result = await taskApi.deleteSubtask(wsId, pId, tId, 'st-1');
      expect(deleteSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/subtasks/st-1`,
        {}
      );
      expect(result.success).toBe(true);
    });
  });

  describe('Comments Endpoints', () => {
    it('15. getComments sends GET /comments and returns comments with pagination', async () => {
      const mockComments = [{ id: 'cm-1', content: 'Nice progress' }];
      const mockPagination = { page: 1, limit: 50, total: 1, totalPages: 1 };
      const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        comments: mockComments,
        pagination: mockPagination,
      });

      const result = await taskApi.getComments(wsId, pId, tId);
      expect(getSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/comments`,
        {}
      );
      expect(result.comments).toEqual(mockComments);
      expect(result.pagination).toEqual(mockPagination);
    });

    it('16. createComment sends POST /comments with content', async () => {
      const mockComment = { id: 'cm-1', content: 'Review ready' };
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        comment: mockComment,
      });

      const result = await taskApi.createComment(wsId, pId, tId, {
        content: 'Review ready',
      });
      expect(postSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/comments`,
        { content: 'Review ready' },
        {}
      );
      expect(result).toEqual(mockComment);
    });

    it('17. updateComment sends PATCH /comments/:commentId with content', async () => {
      const mockComment = { id: 'cm-1', content: 'Updated content' };
      const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        comment: mockComment,
      });

      const result = await taskApi.updateComment(wsId, pId, tId, 'cm-1', {
        content: 'Updated content',
      });
      expect(patchSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/comments/cm-1`,
        { content: 'Updated content' },
        {}
      );
      expect(result).toEqual(mockComment);
    });

    it('18. deleteComment sends DELETE /comments/:commentId', async () => {
      const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({
        success: true,
      });

      const result = await taskApi.deleteComment(wsId, pId, tId, 'cm-1');
      expect(deleteSpy).toHaveBeenCalledWith(
        `/workspaces/${wsId}/projects/${pId}/tasks/${tId}/comments/cm-1`,
        {}
      );
      expect(result.success).toBe(true);
    });
  });
});
