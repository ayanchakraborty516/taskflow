import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { AuthProvider, AUTH_STATUS } from '../app/providers/AuthProvider.jsx';
import { useAuth } from '../features/auth/hooks/useAuth.js';
import { authApi } from '../features/auth/api/authApi.js';
import { tokenStore } from '../lib/security/tokenStore.js';
import { tabCoordinator, AUTH_EVENTS } from '../lib/security/tabCoordinator.js';
import { ApiError } from '../lib/api/apiError.js';
import { disconnectSocket } from '../lib/realtime/socketClient.js';

vi.mock('../lib/realtime/socketClient.js', () => ({ disconnectSocket: vi.fn() }));

// Test consumer component
const AuthConsumer = () => {
  const {
    user,
    status,
    isAuthenticated,
    isInitializing,
    isRecoverableError,
    login,
    logout,
    logoutAll,
    error,
  } = useAuth();

  return (
    <div>
      <div data-testid="status">{status}</div>
      <div data-testid="isAuthenticated">{String(isAuthenticated)}</div>
      <div data-testid="isInitializing">{String(isInitializing)}</div>
      <div data-testid="isRecoverableError">{String(isRecoverableError)}</div>
      <div data-testid="userEmail">{user?.email || 'no-user'}</div>
      <div data-testid="error">{error ? error.message : 'no-error'}</div>
      <button
        onClick={() => login({ email: 'user@example.com', password: 'Password123!' })}
      >
        Sign In
      </button>
      <button onClick={() => logout()}>Sign Out</button>
      <button onClick={() => logoutAll().catch(() => {})}>Sign Out All</button>
    </div>
  );
};

describe('AuthProvider: Session Lifecycle & Concurrency Invariants', () => {
  beforeEach(() => {
    tokenStore.clearAccessToken();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('takes the refresh lock once through the real API client on startup', async () => {
    const lock = vi.spyOn(tabCoordinator, 'withRefreshLock');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ data: { accessToken: 'rotated.jwt', expiresIn: 900 } })
        )
        .mockResolvedValueOnce(
          Response.json({
            data: { user: { id: 'u-123', email: 'restored@example.com' } },
          })
        )
    );

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    expect(await screen.findByText('restored@example.com')).toBeInTheDocument();
    expect(lock).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('1. successfully restores session on startup via refresh -> getMe flow', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValueOnce('mock.rotated.jwt');
    vi.spyOn(authApi, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'u-123',
        email: 'restored@example.com',
        displayName: 'Restored User',
      },
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    // Initial state is INITIALIZING
    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.INITIALIZING);
    expect(screen.getByTestId('isInitializing')).toHaveTextContent('true');

    // Wait for resolution
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.AUTHENTICATED);
    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('true');
    expect(screen.getByTestId('userEmail')).toHaveTextContent('restored@example.com');
  });

  it('2. transitions to UNAUTHENTICATED on startup when no refresh cookie exists (401)', async () => {
    vi.spyOn(authApi, 'refresh').mockRejectedValueOnce(
      new ApiError('Refresh token required', {
        status: 401,
        code: 'MISSING_REFRESH_TOKEN',
      })
    );

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
  });

  it('3. transitions to RECOVERABLE_ERROR on startup if backend network is unavailable', async () => {
    vi.spyOn(authApi, 'refresh').mockRejectedValueOnce(
      new ApiError('Failed to fetch', { isNetworkError: true })
    );

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.RECOVERABLE_ERROR);
    expect(screen.getByTestId('isRecoverableError')).toHaveTextContent('true');
    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('false');
  });

  it('4. login successfully authenticates user and notifies other tabs', async () => {
    vi.spyOn(authApi, 'refresh').mockRejectedValueOnce(
      new ApiError('No session', { status: 401 })
    );
    const broadcastSpy = vi.spyOn(tabCoordinator, 'broadcast');

    vi.spyOn(authApi, 'login').mockResolvedValueOnce({
      accessToken: 'login.jwt',
      expiresIn: 900,
      user: { id: 'u-login', email: 'user@example.com' },
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Click login
    await act(async () => {
      screen.getByText('Sign In').click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.AUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('user@example.com');
    expect(broadcastSpy).toHaveBeenCalledWith(
      AUTH_EVENTS.LOGIN,
      expect.objectContaining({ userId: 'u-login' })
    );
  });

  it('5. logout purges local session and broadcasts LOGOUT event', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValueOnce('token.jwt');
    vi.spyOn(authApi, 'getMe').mockResolvedValueOnce({
      user: { id: 'u-1', email: 'active@example.com' },
    });
    vi.spyOn(authApi, 'logout').mockResolvedValueOnce({
      message: 'Logged out',
    });
    const broadcastSpy = vi.spyOn(tabCoordinator, 'broadcast');

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('true');

    // Click logout
    await act(async () => {
      screen.getByText('Sign Out').click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
    expect(broadcastSpy).toHaveBeenCalledWith(AUTH_EVENTS.LOGOUT);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('6. operation epoch guard: prevents late async restore from overwriting explicit logout', async () => {
    let delayedResolve;
    const delayedPromise = new Promise(resolve => {
      delayedResolve = resolve;
    });

    // Refresh hangs until after logout
    vi.spyOn(authApi, 'refresh').mockImplementationOnce(() => delayedPromise);
    vi.spyOn(authApi, 'logout').mockResolvedValueOnce({
      message: 'Logged out',
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    // Explicitly logout while restoration is still in-flight
    await act(async () => {
      screen.getByText('Sign Out').click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);

    // Now resolve the late restoration
    await act(async () => {
      delayedResolve('late.jwt');
    });

    // Status MUST remain UNAUTHENTICATED due to the epoch guard!
    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
  });

  it('7. responds to cross-tab LOGOUT coordination event', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValueOnce('token.jwt');
    vi.spyOn(authApi, 'getMe').mockResolvedValueOnce({
      user: { id: 'u-1', email: 'tab1@example.com' },
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('true');

    // Simulate other tab sending LOGOUT
    await act(async () => {
      tabCoordinator._handleMessage({
        data: {
          action: AUTH_EVENTS.LOGOUT,
          senderTabId: 'other_tab',
          generation: 5,
          timestamp: Date.now(),
        },
      });
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
  });

  it('8. logoutAll successfully revokes all sessions and broadcasts SESSION_REVOKED', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValueOnce('token.jwt');
    vi.spyOn(authApi, 'getMe').mockResolvedValueOnce({
      user: { id: 'u-1', email: 'active@example.com' },
    });
    vi.spyOn(authApi, 'logoutAll').mockResolvedValueOnce({
      message: 'All sessions revoked',
    });
    const broadcastSpy = vi.spyOn(tabCoordinator, 'broadcast');

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('true');

    await act(async () => {
      screen.getByText('Sign Out All').click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
    expect(broadcastSpy).toHaveBeenCalledWith(AUTH_EVENTS.SESSION_REVOKED);
    expect(disconnectSocket).toHaveBeenCalledTimes(1);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('9. logoutAll failure: purges local state, broadcasts SESSION_REVOKED, sets error, and does not mask failure', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValueOnce('token.jwt');
    vi.spyOn(authApi, 'getMe').mockResolvedValueOnce({
      user: { id: 'u-1', email: 'active@example.com' },
    });
    vi.spyOn(authApi, 'logoutAll').mockRejectedValueOnce(
      new ApiError('Network disconnected', { isNetworkError: true })
    );
    const broadcastSpy = vi.spyOn(tabCoordinator, 'broadcast');

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('isAuthenticated')).toHaveTextContent('true');

    // Trigger logoutAll which rejects
    await act(async () => {
      screen.getByText('Sign Out All').click();
    });

    // Local state is still cleared for safety
    expect(screen.getByTestId('status')).toHaveTextContent(AUTH_STATUS.UNAUTHENTICATED);
    expect(screen.getByTestId('userEmail')).toHaveTextContent('no-user');
    expect(tokenStore.getAccessToken()).toBeNull();
    expect(broadcastSpy).toHaveBeenCalledWith(AUTH_EVENTS.SESSION_REVOKED);
    // Error is preserved and not masked
    expect(screen.getByTestId('error')).toHaveTextContent('Network disconnected');
  });
});
