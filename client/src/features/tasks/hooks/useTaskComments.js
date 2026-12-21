import { useState, useEffect, useRef, useCallback } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useTaskComments = (
  projectId,
  taskId,
  initialComments = [],
  options = {}
) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [comments, setComments] = useState(initialComments || []);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 0,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  const loadComments = useCallback(
    async (page = 1) => {
      if (!workspaceId || !projectId || !taskId) {
        setComments([]);
        return;
      }

      const currentEpoch = ++operationEpoch.current;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
      }
      const abortController = new AbortController();
      activeAbortController.current = abortController;

      setIsLoading(true);
      setError(null);

      try {
        const result = await taskApi.listComments(
          workspaceId,
          projectId,
          taskId,
          { page, limit: 50 },
          { signal: abortController.signal }
        );

        if (currentEpoch !== operationEpoch.current) return;

        setComments(result.comments || []);
        if (result.pagination) {
          setPagination(result.pagination);
        }
      } catch (err) {
        if (currentEpoch !== operationEpoch.current) return;
        if (err?.isAborted || err?.name === 'AbortError') return;

        const apiErr = ApiError.fromError(err);
        setError(apiErr);
      } finally {
        if (currentEpoch === operationEpoch.current) {
          setIsLoading(false);
          if (activeAbortController.current === abortController) {
            activeAbortController.current = null;
          }
        }
      }
    },
    [workspaceId, projectId, taskId]
  );

  useEffect(() => {
    if (taskId) {
      loadComments(1);
    } else {
      setComments([]);
    }

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadComments, taskId]);

  const addComment = useCallback(
    async content => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const created = await taskApi.createComment(workspaceId, projectId, taskId, {
        content,
      });
      setComments(prev =>
        prev.some(comment => comment.id === created.id) ? prev : [...prev, created]
      );
      return created;
    },
    [workspaceId, projectId, taskId]
  );

  const editComment = useCallback(
    async (commentId, content) => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const updated = await taskApi.updateComment(
        workspaceId,
        projectId,
        taskId,
        commentId,
        {
          content,
        }
      );
      setComments(prev => prev.map(c => (c.id === commentId ? { ...c, ...updated } : c)));
      return updated;
    },
    [workspaceId, projectId, taskId]
  );

  const deleteComment = useCallback(
    async commentId => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      await taskApi.deleteComment(workspaceId, projectId, taskId, commentId);
      setComments(prev => prev.filter(c => c.id !== commentId));
    },
    [workspaceId, projectId, taskId]
  );

  return {
    comments,
    pagination,
    isLoading,
    error,
    addComment,
    editComment,
    deleteComment,
    refresh: loadComments,
  };
};

export default useTaskComments;
