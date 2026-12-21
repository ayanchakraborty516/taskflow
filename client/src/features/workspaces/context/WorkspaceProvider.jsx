import React, {
  createContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useContext,
  useMemo,
} from 'react';
import { workspaceApi } from '../api/workspaceApi.js';
import { AuthContext } from '../../../app/providers/AuthProvider.jsx';
import { ApiError } from '../../../lib/api/apiError.js';

export const WORKSPACE_STATUS = {
  IDLE: 'IDLE',
  LOADING: 'LOADING',
  READY: 'READY',
  EMPTY: 'EMPTY',
  ERROR: 'ERROR',
};

const STORAGE_KEY_PREFIX = 'taskflow_active_workspace';

export const getWorkspaceStorageKey = userId => {
  return userId ? `${STORAGE_KEY_PREFIX}:${userId}` : null;
};

const defaultContextValue = {
  workspaces: [],
  activeWorkspace: null,
  activeWorkspaceId: null,
  currentUserRole: null,
  status: WORKSPACE_STATUS.IDLE,
  error: null,
  isLoading: false,
  isReady: false,
  isEmpty: false,
  loadWorkspaces: async () => {},
  selectWorkspace: () => {},
  createWorkspace: async () => {},
  refreshActiveWorkspace: async () => {},
  updateWorkspace: async () => {},
  leaveWorkspace: async () => {},
  transferOwnership: async () => {},
  clearWorkspaceState: () => {},
};

export const WorkspaceContext = createContext(defaultContextValue);

export const WorkspaceProvider = ({ children }) => {
  const auth = useContext(AuthContext);
  const userId = auth?.user?.id;
  const isAuthenticated = !!auth?.isAuthenticated;

  const [workspaces, setWorkspaces] = useState([]);
  const [activeWorkspace, setActiveWorkspace] = useState(null);
  const [status, setStatus] = useState(WORKSPACE_STATUS.IDLE);
  const [error, setError] = useState(null);

  // Request epoch guard: prevents stale async responses from overwriting newer selections or state
  const operationEpoch = useRef(0);
  const activeAbortController = useRef(null);

  /**
   * Resets all workspace state back to IDLE.
   */
  const clearWorkspaceState = useCallback(() => {
    operationEpoch.current += 1;
    if (activeAbortController.current) {
      activeAbortController.current.abort();
      activeAbortController.current = null;
    }
    setWorkspaces([]);
    setActiveWorkspace(null);
    setStatus(WORKSPACE_STATUS.IDLE);
    setError(null);
  }, []);

  /**
   * Selects an active workspace by ID and persists to user-scoped localStorage.
   */
  const selectWorkspace = useCallback(
    workspaceId => {
      if (!workspaceId) return;

      const target = workspaces.find(w => w.id === workspaceId);
      if (target) {
        setActiveWorkspace(target);
        if (userId) {
          try {
            localStorage.setItem(getWorkspaceStorageKey(userId), target.id);
          } catch {
            // Storage write failure non-fatal
          }
        }
      }
    },
    [workspaces, userId]
  );

  /**
   * Loads all workspaces for the authenticated user and restores or verifies active workspace.
   */
  const loadWorkspaces = useCallback(
    async (preferredWorkspaceId = null) => {
      if (!isAuthenticated || !userId) {
        clearWorkspaceState();
        return;
      }

      const currentEpoch = ++operationEpoch.current;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
      }
      const abortController = new AbortController();
      activeAbortController.current = abortController;

      setStatus(WORKSPACE_STATUS.LOADING);
      setError(null);

      try {
        const fetchedWorkspaces = await workspaceApi.getMyWorkspaces({
          signal: abortController.signal,
        });

        if (currentEpoch !== operationEpoch.current) {
          return;
        }

        if (!Array.isArray(fetchedWorkspaces) || fetchedWorkspaces.length === 0) {
          setWorkspaces([]);
          setActiveWorkspace(null);
          setStatus(WORKSPACE_STATUS.EMPTY);
          if (userId) {
            try {
              localStorage.removeItem(getWorkspaceStorageKey(userId));
            } catch {
              // Ignore storage errors
            }
          }
          return;
        }

        setWorkspaces(fetchedWorkspaces);

        // Determine which workspace should be active:
        // 1. Explicitly requested preferredWorkspaceId (e.g. freshly created or accepted)
        // 2. User-scoped localStorage saved ID
        // 3. Fallback to first workspace in array
        let savedId = preferredWorkspaceId;
        if (!savedId && userId) {
          try {
            savedId = localStorage.getItem(getWorkspaceStorageKey(userId));
          } catch {
            savedId = null;
          }
        }

        const matchedWorkspace =
          fetchedWorkspaces.find(w => w.id === savedId) || fetchedWorkspaces[0];

        setActiveWorkspace(matchedWorkspace);
        setStatus(WORKSPACE_STATUS.READY);

        if (userId && matchedWorkspace) {
          try {
            localStorage.setItem(getWorkspaceStorageKey(userId), matchedWorkspace.id);
          } catch {
            // Ignore storage errors
          }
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
        setStatus(WORKSPACE_STATUS.ERROR);
      } finally {
        if (activeAbortController.current === abortController) {
          activeAbortController.current = null;
        }
      }
    },
    [isAuthenticated, userId, clearWorkspaceState]
  );

  /**
   * Creates a new workspace and sets it as active immediately.
   */
  const createWorkspace = useCallback(
    async ({ name, slug }) => {
      const createdWorkspace = await workspaceApi.createWorkspace({ name, slug });

      // Cancel any in-flight loadWorkspaces so an older list response cannot
      // overwrite the newly created workspace or revert active selection.
      operationEpoch.current += 1;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
        activeAbortController.current = null;
      }

      // Add to list, select as active, update localStorage, set status to READY
      setWorkspaces(prev => {
        const exists = prev.some(w => w.id === createdWorkspace.id);
        return exists ? prev : [createdWorkspace, ...prev];
      });

      setActiveWorkspace(createdWorkspace);
      setStatus(WORKSPACE_STATUS.READY);
      setError(null);

      if (userId) {
        try {
          localStorage.setItem(getWorkspaceStorageKey(userId), createdWorkspace.id);
        } catch {
          // Ignore storage errors
        }
      }

      return createdWorkspace;
    },
    [userId]
  );

  /**
   * Refreshes the active workspace's metadata from server.
   */
  const refreshActiveWorkspace = useCallback(async () => {
    if (!activeWorkspace?.id) return;

    try {
      const refreshed = await workspaceApi.getWorkspace(activeWorkspace.id);
      setActiveWorkspace(refreshed);
      setWorkspaces(prev =>
        prev.map(w => (w.id === refreshed.id ? { ...w, ...refreshed } : w))
      );
      return refreshed;
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      // If workspace no longer accessible (e.g. removed or deleted: 404), reload all workspaces
      if (apiErr.status === 404) {
        await loadWorkspaces();
      }
      throw apiErr;
    }
  }, [activeWorkspace?.id, loadWorkspaces]);

  /**
   * Updates workspace metadata (name).
   */
  const updateWorkspace = useCallback(
    async (workspaceId, { name }) => {
      const updated = await workspaceApi.updateWorkspace(workspaceId, { name });

      setWorkspaces(prev =>
        prev.map(w => (w.id === updated.id ? { ...w, ...updated } : w))
      );

      if (activeWorkspace?.id === updated.id) {
        setActiveWorkspace(prev => ({ ...prev, ...updated }));
      }

      return updated;
    },
    [activeWorkspace?.id]
  );

  /**
   * Voluntarily leaves a workspace. Enforces selection of fallback workspace or EMPTY state.
   */
  const leaveWorkspace = useCallback(
    async workspaceId => {
      const result = await workspaceApi.leaveWorkspace(workspaceId);
      const remaining = workspaces.filter(w => w.id !== workspaceId);
      setWorkspaces(remaining);

      if (activeWorkspace?.id === workspaceId) {
        if (remaining.length > 0) {
          const nextActive = remaining[0];
          setActiveWorkspace(nextActive);
          setStatus(WORKSPACE_STATUS.READY);
          if (userId) {
            try {
              localStorage.setItem(getWorkspaceStorageKey(userId), nextActive.id);
            } catch {
              // Ignore storage errors
            }
          }
        } else {
          setActiveWorkspace(null);
          setStatus(WORKSPACE_STATUS.EMPTY);
          if (userId) {
            try {
              localStorage.removeItem(getWorkspaceStorageKey(userId));
            } catch {
              // Ignore storage errors
            }
          }
        }
      }

      return result;
    },
    [workspaces, activeWorkspace?.id, userId]
  );

  /**
   * Transfers workspace ownership to an active member and demotes caller immediately.
   */
  const transferOwnership = useCallback(
    async (workspaceId, { targetUserId, demoteToRole = 'ADMIN' }) => {
      const result = await workspaceApi.transferOwnership(workspaceId, {
        targetUserId,
        demoteToRole,
      });

      // Update in-memory workspace role immediately to demoteToRole
      setWorkspaces(prev =>
        prev.map(w => (w.id === workspaceId ? { ...w, role: demoteToRole } : w))
      );

      if (activeWorkspace?.id === workspaceId) {
        setActiveWorkspace(prev => ({
          ...prev,
          role: demoteToRole,
        }));
      }

      return result;
    },
    [activeWorkspace?.id]
  );

  // Sync workspace lifecycle with authentication state
  useEffect(() => {
    if (isAuthenticated && userId) {
      loadWorkspaces();
    } else {
      clearWorkspaceState();
    }
  }, [isAuthenticated, userId, loadWorkspaces, clearWorkspaceState]);

  const value = useMemo(
    () => ({
      workspaces,
      activeWorkspace,
      activeWorkspaceId: activeWorkspace?.id || null,
      currentUserRole: activeWorkspace?.role || null,
      status,
      error,
      isLoading: status === WORKSPACE_STATUS.LOADING,
      isReady: status === WORKSPACE_STATUS.READY,
      isEmpty: status === WORKSPACE_STATUS.EMPTY,
      loadWorkspaces,
      selectWorkspace,
      createWorkspace,
      refreshActiveWorkspace,
      updateWorkspace,
      leaveWorkspace,
      transferOwnership,
      clearWorkspaceState,
    }),
    [
      workspaces,
      activeWorkspace,
      status,
      error,
      loadWorkspaces,
      selectWorkspace,
      createWorkspace,
      refreshActiveWorkspace,
      updateWorkspace,
      leaveWorkspace,
      transferOwnership,
      clearWorkspaceState,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export default WorkspaceProvider;
