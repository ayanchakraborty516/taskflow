import { useState, useEffect, useRef, useCallback } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useTasks = (projectId, options = {}) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [tasks, setTasks] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 100,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = useState(options.initialStatus || 'ALL');
  const [priorityFilter, setPriorityFilter] = useState(options.initialPriority || 'ALL');
  const [sortBy, setSortBy] = useState(options.initialSortBy || 'createdAt');
  const [sortOrder, setSortOrder] = useState(options.initialSortOrder || 'desc');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);
  const loadedScopeRef = useRef(null);

  const loadTasks = useCallback(
    async ({ silent } = {}) => {
      const scopeKey = `${workspaceId || ''}:${projectId || ''}`;
      if (!workspaceId || !projectId) {
        loadedScopeRef.current = null;
        setTasks([]);
        setPagination({ page: 1, limit: 100, total: 0, totalPages: 0 });
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const currentEpoch = ++operationEpoch.current;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
      }
      const abortController = new AbortController();
      activeAbortController.current = abortController;

      const isBackgroundRefresh =
        typeof silent === 'boolean' ? silent : loadedScopeRef.current === scopeKey;

      if (isBackgroundRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const result = await taskApi.listTasks(
          workspaceId,
          projectId,
          {
            page,
            limit: options.limit || 100,
            status: statusFilter !== 'ALL' ? statusFilter : undefined,
            priority: priorityFilter !== 'ALL' ? priorityFilter : undefined,
            sortBy,
            sortOrder,
          },
          { signal: abortController.signal }
        );

        if (currentEpoch !== operationEpoch.current) return;

        loadedScopeRef.current = scopeKey;
        setTasks(result.tasks || []);
        if (result.pagination) {
          setPagination(result.pagination);
        }
      } catch (err) {
        if (currentEpoch !== operationEpoch.current) return;
        if (err.name === 'AbortError') return;

        const apiErr = ApiError.fromError(err);
        setError(apiErr);
        if (!isBackgroundRefresh) {
          setTasks([]);
        }
      } finally {
        if (currentEpoch === operationEpoch.current) {
          setIsLoading(false);
          setIsRefreshing(false);
          if (activeAbortController.current === abortController) {
            activeAbortController.current = null;
          }
        }
      }
    },
    [
      workspaceId,
      projectId,
      page,
      statusFilter,
      priorityFilter,
      sortBy,
      sortOrder,
      options.limit,
    ]
  );

  useEffect(() => {
    loadTasks();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadTasks]);

  const createTask = useCallback(
    async payload => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }
      const created = await taskApi.createTask(workspaceId, projectId, payload);
      setTasks(prev => [created, ...prev]);
      return created;
    },
    [workspaceId, projectId]
  );

  /**
   * Optimistic reordering with automatic rollback on rejection or ordering conflict
   */
  const reorderTask = useCallback(
    async ({ taskId, targetStatus, afterTaskId }) => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      // Snapshot previous state for rollback
      const previousTasks = [...tasks];

      // Tentatively apply local state transition
      setTasks(prev => {
        const targetTask = prev.find(t => t.id === taskId);
        if (!targetTask) return prev;

        const updated = {
          ...targetTask,
          ...(targetStatus ? { status: targetStatus } : {}),
        };

        const remaining = prev.filter(t => t.id !== taskId);

        if (!afterTaskId) {
          return [updated, ...remaining];
        }

        const afterIndex = remaining.findIndex(t => t.id === afterTaskId);
        if (afterIndex === -1) {
          return [...remaining, updated];
        }

        const next = [...remaining];
        next.splice(afterIndex + 1, 0, updated);
        return next;
      });

      try {
        const committedTask = await taskApi.reorderTask(workspaceId, projectId, taskId, {
          targetStatus,
          afterTaskId,
        });

        // Reconcile committed task properties
        setTasks(prev =>
          prev.map(t => (t.id === taskId ? { ...t, ...committedTask } : t))
        );
        return committedTask;
      } catch (err) {
        // Roll back on any failure or 409 conflict
        setTasks(previousTasks);
        throw err;
      }
    },
    [workspaceId, projectId, tasks]
  );

  const updateTaskInState = useCallback((taskId, updatedFields) => {
    setTasks(prev => prev.map(t => (t.id === taskId ? { ...t, ...updatedFields } : t)));
  }, []);

  const removeTaskFromState = useCallback(taskId => {
    setTasks(prev => prev.filter(t => t.id !== taskId));
  }, []);

  const refresh = useCallback(() => loadTasks({ silent: true }), [loadTasks]);

  return {
    tasks,
    pagination,
    statusFilter,
    priorityFilter,
    sortBy,
    sortOrder,
    page,
    isLoading,
    isRefreshing,
    error,
    setStatusFilter,
    setPriorityFilter,
    setSortBy,
    setSortOrder,
    setPage,
    createTask,
    reorderTask,
    updateTaskInState,
    removeTaskFromState,
    refresh,
  };
};

export default useTasks;
