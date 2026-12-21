import { useState, useEffect, useRef, useCallback } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useTask = (projectId, taskId, options = {}) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [task, setTask] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isNotFound, setIsNotFound] = useState(false);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  // HTTP responses and room events can arrive in either order. Both use the
  // same UTC timestamp from the task DTO.
  const applyTaskUpdate = useCallback(
    updated => {
      if (updated?.id !== taskId) return;
      setTask(previous => {
        if (previous?.id !== updated.id) return updated;
        if (previous.updatedAt > updated.updatedAt) return previous;
        return { ...previous, ...updated };
      });
    },
    [taskId]
  );

  const loadTask = useCallback(async () => {
    if (!workspaceId || !projectId || !taskId) {
      setTask(null);
      setIsLoading(false);
      setIsNotFound(false);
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
    setIsNotFound(false);

    try {
      const fetched = await taskApi.getTask(workspaceId, projectId, taskId, {
        signal: abortController.signal,
      });

      if (currentEpoch !== operationEpoch.current) return;
      applyTaskUpdate(fetched);
    } catch (err) {
      if (currentEpoch !== operationEpoch.current) return;
      if (err?.isAborted || err?.name === 'AbortError') return;

      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      setTask(null);
      if (apiErr.status === 404) {
        setIsNotFound(true);
      }
    } finally {
      if (currentEpoch === operationEpoch.current) {
        setIsLoading(false);
        if (activeAbortController.current === abortController) {
          activeAbortController.current = null;
        }
      }
    }
  }, [workspaceId, projectId, taskId, applyTaskUpdate]);

  useEffect(() => {
    loadTask();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadTask]);

  const updateTask = useCallback(
    async payload => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const updated = await taskApi.updateTask(workspaceId, projectId, taskId, payload);
      applyTaskUpdate(updated);
      return updated;
    },
    [workspaceId, projectId, taskId, applyTaskUpdate]
  );

  return {
    task,
    isLoading,
    error,
    isNotFound,
    applyTaskUpdate,
    updateTask,
    refresh: loadTask,
  };
};

export default useTask;
