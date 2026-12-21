import { useState, useEffect, useRef, useCallback } from 'react';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

/**
 * TaskFlow 2.0 — useProjects Custom Hook
 *
 * Manages workspace-scoped project listing, pagination, status filtering,
 * and project creation with strict AbortController and epoch-guarded isolation.
 *
 * @param {string} [workspaceIdProp] - Optional workspace ID override
 * @returns {Object} Project listing state and mutation methods
 */
export const useProjects = (workspaceIdProp = null) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = workspaceIdProp || activeWorkspaceId;

  const [projects, setProjects] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  /**
   * Fetches projects for the current workspace and active filters.
   */
  const loadProjects = useCallback(
    async (options = {}) => {
      if (!workspaceId) {
        setProjects([]);
        setPagination({ page: 1, limit: 20, total: 0, totalPages: 0 });
        setIsLoading(false);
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

      const queryStatus = options.status !== undefined ? options.status : statusFilter;
      const queryPage = options.page !== undefined ? options.page : page;

      try {
        const result = await projectApi.getProjects(
          workspaceId,
          {
            status: queryStatus,
            page: queryPage,
            limit: options.limit || 20,
          },
          { signal: abortController.signal }
        );

        if (currentEpoch !== operationEpoch.current) {
          return;
        }

        setProjects(result.projects || []);
        if (result.pagination) {
          setPagination(result.pagination);
        }
      } catch (err) {
        if (currentEpoch !== operationEpoch.current) {
          return;
        }
        if (err?.isAborted || err?.name === 'AbortError') {
          return;
        }

        const apiErr = ApiError.fromError(err);
        setError(apiErr);
        setProjects([]);
      } finally {
        if (currentEpoch === operationEpoch.current) {
          setIsLoading(false);
          if (activeAbortController.current === abortController) {
            activeAbortController.current = null;
          }
        }
      }
    },
    [workspaceId, statusFilter, page]
  );

  // Automatically fetch projects when workspaceId, statusFilter, or page changes
  useEffect(() => {
    loadProjects();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadProjects]);

  /**
   * Updates status filter and resets page to 1.
   */
  const handleSetStatusFilter = useCallback(newStatus => {
    setStatusFilter(newStatus);
    setPage(1);
  }, []);

  /**
   * Creates a new project in the workspace and refreshes project list.
   */
  const createProject = useCallback(
    async payload => {
      if (!workspaceId) {
        throw new Error('No active workspace selected.');
      }

      const created = await projectApi.createProject(workspaceId, payload);
      // Prepend or refresh
      setProjects(prev => [created, ...prev]);
      return created;
    },
    [workspaceId]
  );

  /**
   * Refreshes the project list using current filter state.
   */
  const refresh = useCallback(async () => {
    await loadProjects();
  }, [loadProjects]);

  return {
    projects,
    pagination,
    statusFilter,
    page,
    isLoading,
    error,
    setStatusFilter: handleSetStatusFilter,
    setPage,
    createProject,
    refresh,
  };
};

export default useProjects;
