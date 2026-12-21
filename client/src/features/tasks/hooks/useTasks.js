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
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);
  const loadedScopeRef = useRef(null);
  const [revision, setRevision] = useState(0);
  const refreshTimer = useRef(null);

  // Local mutations and their socket echoes can arrive together. Reload the
  // current server page once so ordering, filters and totals stay consistent.
  const refresh = useCallback(() => {
    if (refreshTimer.current !== null) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      setRevision(value => value + 1);
    }, 50);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
    },
    []
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = setTimeout(
      () => {
        setSearch(trimmed);
        setPage(1);
      },
      trimmed ? 200 : 0
    );
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const loadTasks = useCallback(async () => {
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

    const query = {
      page,
      limit: options.limit || 100,
      status: statusFilter !== 'ALL' ? statusFilter : undefined,
      priority: priorityFilter !== 'ALL' ? priorityFilter : undefined,
      search: search || undefined,
      sortBy,
      sortOrder,
    };
    const scopeKey = JSON.stringify([workspaceId, projectId, query]);
    const isBackgroundRefresh = loadedScopeRef.current === scopeKey;
    setIsRefreshing(isBackgroundRefresh);
    setIsLoading(!isBackgroundRefresh);
    setError(null);

    try {
      const result = await taskApi.listTasks(workspaceId, projectId, query, {
        signal: abortController.signal,
      });

      if (currentEpoch !== operationEpoch.current) return;

      // A deletion or a filter-changing edit can remove the entire last page.
      const lastPage = Math.max(1, result.pagination?.totalPages ?? page);
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }

      loadedScopeRef.current = scopeKey;
      setTasks(result.tasks || []);
      if (result.pagination) {
        setPagination(result.pagination);
      }
    } catch (err) {
      if (currentEpoch !== operationEpoch.current) return;
      if (err?.isAborted || err?.name === 'AbortError') return;

      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      if (!isBackgroundRefresh) {
        loadedScopeRef.current = null;
        setTasks([]);
        setPagination(null);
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
  }, [
    workspaceId,
    projectId,
    page,
    search,
    statusFilter,
    priorityFilter,
    sortBy,
    sortOrder,
    options.limit,
  ]);

  useEffect(() => {
    loadTasks();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadTasks, revision]);

  const createTask = useCallback(
    async payload => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }
      const created = await taskApi.createTask(workspaceId, projectId, payload);
      // When the whole project fits on this unfiltered page, the new card
      // belongs here immediately. Deduplicate a possible earlier socket refresh.
      if (
        !search &&
        statusFilter === 'ALL' &&
        priorityFilter === 'ALL' &&
        page === 1 &&
        pagination?.total < pagination?.limit
      ) {
        setTasks(prev =>
          prev.some(task => task.id === created.id) ? prev : [...prev, created]
        );
      }
      refresh();
      return created;
    },
    [
      workspaceId,
      projectId,
      refresh,
      page,
      pagination,
      search,
      statusFilter,
      priorityFilter,
    ]
  );

  const setStatusFilterSafe = useCallback(val => {
    setStatusFilter(val);
    setPage(1);
  }, []);

  const setPriorityFilterSafe = useCallback(val => {
    setPriorityFilter(val);
    setPage(1);
  }, []);

  const setSortBySafe = useCallback(val => {
    setSortBy(val);
    setPage(1);
  }, []);

  const setSortOrderSafe = useCallback(val => {
    setSortOrder(val);
    setPage(1);
  }, []);

  /**
   * Optimistic reordering with safe single-task rollback on failure or conflict.
   */
  const reorderTask = useCallback(
    async ({ taskId, targetStatus, afterTaskId }) => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      const originalIndex = tasks.findIndex(task => task.id === taskId);
      const original = tasks[originalIndex];
      if (!original) return;
      const updated = { ...original, status: targetStatus ?? original.status };

      setTasks(prev => {
        if (!prev.includes(original)) return prev;
        const remaining = prev.filter(t => t.id !== taskId);

        if (afterTaskId === undefined && targetStatus !== original.status) {
          return [...remaining, updated];
        }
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

        refresh();
        return committedTask;
      } catch (err) {
        // Another move or a server refresh may already have replaced this card.
        setTasks(prev => {
          if (!prev.includes(updated)) return prev;
          const remaining = prev.filter(task => task !== updated);
          remaining.splice(originalIndex, 0, original);
          return remaining;
        });
        refresh();
        throw err;
      }
    },
    [workspaceId, projectId, refresh, tasks]
  );

  return {
    tasks,
    pagination,
    statusFilter,
    priorityFilter,
    sortBy,
    sortOrder,
    page,
    searchInput,
    setSearchInput,
    isLoading,
    isRefreshing,
    error,
    setStatusFilter: setStatusFilterSafe,
    setPriorityFilter: setPriorityFilterSafe,
    setSortBy: setSortBySafe,
    setSortOrder: setSortOrderSafe,
    setPage,
    createTask,
    reorderTask,
    refresh,
  };
};

export default useTasks;
