import { useState, useEffect, useRef, useCallback } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useTaskAssignees = (
  projectId,
  taskId,
  initialAssignees = [],
  options = {}
) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [assignees, setAssignees] = useState(initialAssignees || []);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  const loadAssignees = useCallback(async () => {
    if (!workspaceId || !projectId || !taskId) {
      setAssignees([]);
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
      const fetched = await taskApi.listTaskAssignees(workspaceId, projectId, taskId, {
        signal: abortController.signal,
      });

      if (currentEpoch !== operationEpoch.current) return;
      setAssignees(fetched || []);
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
  }, [workspaceId, projectId, taskId]);

  useEffect(() => {
    if (taskId) {
      loadAssignees();
    } else {
      setAssignees([]);
    }

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadAssignees, taskId]);

  const assignUser = useCallback(
    async userId => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const added = await taskApi.assignTaskUser(workspaceId, projectId, taskId, userId);
      setAssignees(prev => {
        const exists = prev.some(a => a.userId === userId);
        return exists ? prev : [...prev, added];
      });
      return added;
    },
    [workspaceId, projectId, taskId]
  );

  const unassignUser = useCallback(
    async userId => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      await taskApi.unassignTaskUser(workspaceId, projectId, taskId, userId);
      setAssignees(prev => prev.filter(a => a.userId !== userId));
    },
    [workspaceId, projectId, taskId]
  );

  return {
    assignees,
    isLoading,
    error,
    assignUser,
    unassignUser,
    refresh: loadAssignees,
  };
};

export default useTaskAssignees;
