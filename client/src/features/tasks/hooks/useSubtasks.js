import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useSubtasks = (projectId, taskId, initialSubtasks = [], options = {}) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [subtasks, setSubtasks] = useState(initialSubtasks || []);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  const loadSubtasks = useCallback(async () => {
    if (!workspaceId || !projectId || !taskId) {
      setSubtasks([]);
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
      const fetched = await taskApi.listSubtasks(workspaceId, projectId, taskId, {
        signal: abortController.signal,
      });

      if (currentEpoch !== operationEpoch.current) return;
      setSubtasks(fetched || []);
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
      loadSubtasks();
    } else {
      setSubtasks([]);
    }

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadSubtasks, taskId]);

  const progress = useMemo(() => {
    const total = subtasks.length;
    const completed = subtasks.filter(s => s.isCompleted).length;
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { completed, total, percentage };
  }, [subtasks]);

  const createSubtask = useCallback(
    async title => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const created = await taskApi.createSubtask(workspaceId, projectId, taskId, {
        title,
      });
      setSubtasks(prev =>
        prev.some(item => item.id === created.id) ? prev : [...prev, created]
      );
      return created;
    },
    [workspaceId, projectId, taskId]
  );

  const toggleSubtask = useCallback(
    async (subtaskId, isCompleted) => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      // Optimistic toggle
      setSubtasks(prev =>
        prev.map(s => (s.id === subtaskId ? { ...s, isCompleted } : s))
      );
      try {
        const updated = await taskApi.updateSubtask(
          workspaceId,
          projectId,
          taskId,
          subtaskId,
          {
            isCompleted,
          }
        );
        setSubtasks(prev =>
          prev.map(s => (s.id === subtaskId ? { ...s, ...updated } : s))
        );
        return updated;
      } catch (err) {
        // Rollback
        setSubtasks(prev =>
          prev.map(s => (s.id === subtaskId ? { ...s, isCompleted: !isCompleted } : s))
        );
        throw err;
      }
    },
    [workspaceId, projectId, taskId]
  );

  const updateSubtaskTitle = useCallback(
    async (subtaskId, title) => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      const updated = await taskApi.updateSubtask(
        workspaceId,
        projectId,
        taskId,
        subtaskId,
        {
          title,
        }
      );
      setSubtasks(prev => prev.map(s => (s.id === subtaskId ? { ...s, ...updated } : s)));
      return updated;
    },
    [workspaceId, projectId, taskId]
  );

  const deleteSubtask = useCallback(
    async subtaskId => {
      if (!workspaceId || !projectId || !taskId) {
        throw new Error('Workspace, Project, and Task IDs are required.');
      }
      await taskApi.deleteSubtask(workspaceId, projectId, taskId, subtaskId);
      setSubtasks(prev => prev.filter(s => s.id !== subtaskId));
    },
    [workspaceId, projectId, taskId]
  );

  return {
    subtasks,
    progress,
    isLoading,
    error,
    createSubtask,
    toggleSubtask,
    updateSubtaskTitle,
    deleteSubtask,
    refresh: loadSubtasks,
  };
};

export default useSubtasks;
