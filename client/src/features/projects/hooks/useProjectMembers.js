import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { ProjectMemberRoles } from '../validation/projectPolicy.js';

/**
 * TaskFlow 2.0 — useProjectMembers Custom Hook
 *
 * Manages project member roster, role updates, member removal, and self-leave
 * with epoch-guarded async state transitions.
 *
 * @param {string} projectId - Project UUID
 * @param {string} [workspaceIdProp] - Optional workspace ID override
 * @returns {Object} Members state and mutation methods
 */
export const useProjectMembers = (projectId, workspaceIdProp = null) => {
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = workspaceIdProp || activeWorkspaceId;

  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  /**
   * Fetches member roster for the project.
   */
  const loadMembers = useCallback(async () => {
    if (!workspaceId || !projectId) {
      setMembers([]);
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

    try {
      const result = await projectApi.getProjectMembers(
        workspaceId,
        projectId,
        { limit: 100 },
        { signal: abortController.signal }
      );

      if (currentEpoch !== operationEpoch.current) {
        return;
      }

      setMembers(result.members || []);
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
      setMembers([]);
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
    loadMembers();

    return () => {
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }
    };
  }, [loadMembers]);

  /**
   * Counts the number of active LEAD members in the project.
   */
  const leadsCount = useMemo(() => {
    return members.filter(m => m.role === ProjectMemberRoles.LEAD).length;
  }, [members]);

  /**
   * Adds a workspace member to the project.
   */
  const addMember = useCallback(
    async ({ userId, role }) => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      const added = await projectApi.addProjectMember(workspaceId, projectId, {
        userId,
        role,
      });

      setMembers(prev => {
        const exists = prev.some(m => m.userId === userId);
        return exists
          ? prev.map(m => (m.userId === userId ? added : m))
          : [...prev, added];
      });

      return added;
    },
    [workspaceId, projectId]
  );

  /**
   * Updates a member's role.
   */
  const updateMemberRole = useCallback(
    async (userId, newRole) => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      const updated = await projectApi.updateProjectMemberRole(
        workspaceId,
        projectId,
        userId,
        newRole
      );

      setMembers(prev => prev.map(m => (m.userId === userId ? updated : m)));
      return updated;
    },
    [workspaceId, projectId]
  );

  /**
   * Removes a member from the project.
   */
  const removeMember = useCallback(
    async userId => {
      if (!workspaceId || !projectId) {
        throw new Error('Workspace and Project IDs are required.');
      }

      await projectApi.removeProjectMember(workspaceId, projectId, userId);
      setMembers(prev => prev.filter(m => m.userId !== userId));
    },
    [workspaceId, projectId]
  );

  /**
   * Authenticated user leaves the project.
   */
  const leaveProject = useCallback(async () => {
    if (!workspaceId || !projectId) {
      throw new Error('Workspace and Project IDs are required.');
    }

    await projectApi.leaveProject(workspaceId, projectId);
  }, [workspaceId, projectId]);

  /**
   * Refreshes member list.
   */
  const refresh = useCallback(async () => {
    await loadMembers();
  }, [loadMembers]);

  return {
    members,
    pagination,
    leadsCount,
    isLoading,
    error,
    addMember,
    updateMemberRole,
    removeMember,
    leaveProject,
    refresh,
  };
};

export default useProjectMembers;
