import { useState, useEffect, useRef, useCallback } from 'react';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';

/**
 * TaskFlow 2.0 — useProject Custom Hook
 *
 * Manages detailed state for a single project: fetching details,
 * updating metadata, modifying lifecycle status, and handling 404 anti-enumeration.
 *
 * @param {string} projectId - Project UUID
 * @param {string} [workspaceIdProp] - Optional workspace ID override
 * @returns {Object} Project state and mutation methods
 */
export const useProject = (projectId, workspaceIdProp = null) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = workspaceIdProp || activeWorkspaceId;

  const [project, setProject] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isNotFound, setIsNotFound] = useState(false);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  /**
   * Fetches single project details.
   */
  const loadProject = useCallback(async () => {
    if (!workspaceId || !projectId) {
      setProject(null);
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
      const fetched = await projectApi.getProject(workspaceId, projectId, {
        signal: abortController.signal,
      });

      if (currentEpoch !== operationEpoch.current) {
        return;
      }

      setProject(fetched);
    } catch (err) {
      if (currentEpoch !== operationEpoch.current) {
        return;
      }
      if (err?.isAborted || err?.name === 'AbortError') {
        return;
      }

      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      setProject(null);

      // Handle 404 Not Found or Anti-enumeration forbidden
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
  }, [workspaceId, projectId]);

  useEffect(() => {
    loadProject();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadProject]);

  /**
   * Updates project metadata (name and/or description).
   */
  const updateProject = useCallback(
    async payload => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      const updated = await projectApi.updateProject(workspaceId, projectId, payload);
      setProject(prev => (prev ? { ...prev, ...updated } : updated));
      return updated;
    },
    [workspaceId, projectId]
  );

  /**
   * Updates project lifecycle status (ACTIVE, COMPLETED, ARCHIVED).
   */
  const updateStatus = useCallback(
    async newStatus => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      const updated = await projectApi.updateProjectStatus(
        workspaceId,
        projectId,
        newStatus
      );
      setProject(prev => (prev ? { ...prev, ...updated } : updated));
      return updated;
    },
    [workspaceId, projectId]
  );

  /**
   * Refreshes project details.
   */
  const refresh = useCallback(async () => {
    await loadProject();
  }, [loadProject]);

  return {
    project,
    isLoading,
    error,
    isNotFound,
    updateProject,
    updateStatus,
    refresh,
  };
};

export default useProject;
