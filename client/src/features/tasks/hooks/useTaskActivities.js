import { useState, useEffect, useRef, useCallback } from 'react';
import { taskApi } from '../api/taskApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

export const useTaskActivities = (projectId, taskId, options = {}) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = options.workspaceId || activeWorkspaceId;

  const [activities, setActivities] = useState([]);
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

  const loadActivities = useCallback(
    async (page = 1) => {
      if (!workspaceId || !projectId || !taskId) {
        setActivities([]);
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
        const result = await taskApi.listTaskActivities(
          workspaceId,
          projectId,
          taskId,
          { page, limit: 50 },
          { signal: abortController.signal }
        );

        if (currentEpoch !== operationEpoch.current) return;

        setActivities(result.activities || []);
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
      loadActivities(1);
    } else {
      setActivities([]);
    }

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadActivities, taskId]);

  return {
    activities,
    pagination,
    isLoading,
    error,
    refresh: loadActivities,
  };
};

export default useTaskActivities;
