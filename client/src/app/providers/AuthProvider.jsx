import React, {
  createContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { authApi } from '../../features/auth/api/authApi.js';
import { apiClient } from '../../lib/api/apiClient.js';
import { tokenStore } from '../../lib/security/tokenStore.js';
import { tabCoordinator, AUTH_EVENTS } from '../../lib/security/tabCoordinator.js';
import { ApiError } from '../../lib/api/apiError.js';
import { disconnectSocket } from '../../lib/realtime/socketClient.js';

export const AUTH_STATUS = {
  INITIALIZING: 'INITIALIZING',
  AUTHENTICATED: 'AUTHENTICATED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  RECOVERABLE_ERROR: 'RECOVERABLE_ERROR',
};

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(AUTH_STATUS.INITIALIZING);
  const [error, setError] = useState(null);

  // Operation epoch guard: increments on explicit logout/revocation to invalidate in-flight async responses
  const operationEpoch = useRef(1);
  const isInitialMount = useRef(true);
  const changePwTimerRef = useRef(null);

  /**
   * Restores session on application startup or across tab coordination events.
   * Flow: POST /auth/refresh (via HttpOnly cookie) -> GET /auth/me -> AUTHENTICATED
   */
  const restoreSession = useCallback(async ({ forceRefresh = false } = {}) => {
    const currentEpoch = operationEpoch.current;
    setStatus(AUTH_STATUS.INITIALIZING);
    setError(null);

    try {
      // The API client owns the cross-tab Web Lock. Requesting it a second
      // time inside the same refresh would wait on our own lock indefinitely.
      if (forceRefresh || !tokenStore.hasAccessToken() || tokenStore.isTokenExpired()) {
        await authApi.refresh();
      }

      // Verify epoch before continuing
      if (currentEpoch !== operationEpoch.current) {
        return;
      }

      // 2. Hydrate user profile from backend
      const meResponse = await authApi.getMe();
      if (currentEpoch !== operationEpoch.current) {
        return;
      }

      const activeUser = meResponse?.user || meResponse;
      setUser(activeUser);
      setStatus(AUTH_STATUS.AUTHENTICATED);
    } catch (err) {
      if (currentEpoch !== operationEpoch.current) {
        return;
      }

      const apiErr = ApiError.fromError(err);

      if (apiErr.isNetworkError) {
        // Network unavailable: transition to RECOVERABLE_ERROR without clearing credentials
        setError(apiErr);
        setStatus(AUTH_STATUS.RECOVERABLE_ERROR);
      } else {
        // Confirmed no session or expired/revoked: transition to UNAUTHENTICATED
        tokenStore.clearAccessToken();
        setUser(null);
        setError(null);
        setStatus(AUTH_STATUS.UNAUTHENTICATED);
      }
    }
  }, []);

  /**
   * Authenticates user credentials, sets user state, and notifies other tabs.
   */
  const login = useCallback(async ({ email, password }) => {
    setError(null);
    try {
      const result = await authApi.login({ email, password });
      setUser(result.user);
      setStatus(AUTH_STATUS.AUTHENTICATED);

      // Broadcast login event to coordinate open tabs
      tabCoordinator.broadcast(AUTH_EVENTS.LOGIN, { userId: result.user?.id });
      return result;
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      throw apiErr;
    }
  }, []);

  /**
   * Registers a new account.
   */
  const register = useCallback(async ({ email, displayName, name, password }) => {
    setError(null);
    try {
      return await authApi.register({
        email,
        displayName: displayName || name,
        password,
      });
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      throw apiErr;
    }
  }, []);

  /**
   * Logs out current device session, increments epoch, and notifies other tabs.
   */
  const logout = useCallback(async () => {
    operationEpoch.current += 1;
    disconnectSocket();
    tokenStore.clearAccessToken();
    setUser(null);
    setStatus(AUTH_STATUS.UNAUTHENTICATED);
    setError(null);

    // Notify other tabs immediately
    tabCoordinator.broadcast(AUTH_EVENTS.LOGOUT);

    try {
      await authApi.logout();
    } catch {
      // Suppress network errors during logout
    }
  }, []);

  /**
   * Revokes all sessions across all devices for the authenticated user.
   * If revocation fails to reach server, local credentials are still purged
   * for safety, but the error is rethrown and set so callers know global
   * revocation could not be confirmed.
   */
  const logoutAll = useCallback(async () => {
    operationEpoch.current += 1;
    let logoutError = null;
    try {
      await authApi.logoutAll();
    } catch (err) {
      logoutError = ApiError.fromError(err);
    } finally {
      disconnectSocket();
      tokenStore.clearAccessToken();
      setUser(null);
      setStatus(AUTH_STATUS.UNAUTHENTICATED);
      tabCoordinator.broadcast(AUTH_EVENTS.SESSION_REVOKED);
    }

    if (logoutError) {
      setError(logoutError);
      throw logoutError;
    } else {
      setError(null);
    }
  }, []);

  /**
   * Changes authenticated user password, revokes sessions, and requires re-login.
   */
  const changePassword = useCallback(async ({ currentPassword, newPassword }) => {
    const currentEpoch = ++operationEpoch.current;
    setError(null);

    try {
      const result = await authApi.changePassword({ currentPassword, newPassword });
      disconnectSocket();
      tabCoordinator.broadcast(AUTH_EVENTS.SESSION_REVOKED);

      if (changePwTimerRef.current) {
        clearTimeout(changePwTimerRef.current);
      }

      changePwTimerRef.current = setTimeout(() => {
        changePwTimerRef.current = null;
        if (operationEpoch.current === currentEpoch) {
          setUser(null);
          setStatus(AUTH_STATUS.UNAUTHENTICATED);
        }
      }, 1500);

      return result;
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr);
      throw apiErr;
    }
  }, []);

  // Initial startup restoration and lifecycle subscriptions
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      restoreSession();
    }

    // Subscribe to fatal session revocations detected by apiClient
    const unsubscribeApiClient = apiClient.onSessionRevoked(() => {
      operationEpoch.current += 1;
      disconnectSocket();
      setUser(null);
      setStatus(AUTH_STATUS.UNAUTHENTICATED);
    });

    // Subscribe to cross-tab coordination events
    const unsubscribeTabCoordinator = tabCoordinator.subscribe(event => {
      if (
        event.action === AUTH_EVENTS.LOGOUT ||
        event.action === AUTH_EVENTS.SESSION_REVOKED
      ) {
        operationEpoch.current += 1;
        tokenStore.clearAccessToken();
        disconnectSocket();
        setUser(null);
        setStatus(AUTH_STATUS.UNAUTHENTICATED);
      } else if (event.action === AUTH_EVENTS.LOGIN) {
        // Another tab signed in (possibly a different account): clear local JWT & force refresh
        operationEpoch.current += 1;
        disconnectSocket();
        tokenStore.clearAccessToken();
        restoreSession({ forceRefresh: true });
      }
    });

    return () => {
      if (changePwTimerRef.current) {
        clearTimeout(changePwTimerRef.current);
        changePwTimerRef.current = null;
      }
      unsubscribeApiClient();
      unsubscribeTabCoordinator();
    };
  }, [restoreSession]);

  const value = useMemo(
    () => ({
      user,
      status,
      error,
      isAuthenticated: status === AUTH_STATUS.AUTHENTICATED,
      isInitializing: status === AUTH_STATUS.INITIALIZING,
      isRecoverableError: status === AUTH_STATUS.RECOVERABLE_ERROR,
      login,
      register,
      logout,
      logoutAll,
      restoreSession,
      changePassword,
    }),
    [
      user,
      status,
      error,
      login,
      register,
      logout,
      logoutAll,
      restoreSession,
      changePassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
