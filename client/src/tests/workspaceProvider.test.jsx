import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import {
  WorkspaceProvider,
  WORKSPACE_STATUS,
  getWorkspaceStorageKey,
} from '../features/workspaces/context/WorkspaceProvider.jsx';
import { useWorkspace } from '../features/workspaces/hooks/useWorkspace.js';
import { workspaceApi } from '../features/workspaces/api/workspaceApi.js';
import { AuthContext } from '../app/providers/AuthProvider.jsx';

// Consumer test helper
const WorkspaceConsumer = () => {
  const {
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    currentUserRole,
    status,
    error,
    isLoading,
    isReady,
    isEmpty,
    selectWorkspace,
    createWorkspace,
    refreshActiveWorkspace,
    updateWorkspace,
    clearWorkspaceState,
  } = useWorkspace();

  return (
    <div>
      <div data-testid="status">{status}</div>
      <div data-testid="isLoading">{String(isLoading)}</div>
      <div data-testid="isReady">{String(isReady)}</div>
      <div data-testid="isEmpty">{String(isEmpty)}</div>
      <div data-testid="count">{workspaces.length}</div>
      <div data-testid="activeId">{activeWorkspaceId || 'none'}</div>
      <div data-testid="activeName">{activeWorkspace?.name || 'none'}</div>
      <div data-testid="activeRole">{currentUserRole || 'none'}</div>
      <div data-testid="error">{error ? error.message : 'none'}</div>

      <button onClick={() => selectWorkspace('ws-2')}>Select WS 2</button>
      <button
        onClick={() =>
          createWorkspace({ name: 'Brand New', slug: 'brand-new' }).catch(() => {})
        }
      >
        Create WS
      </button>
      <button onClick={() => refreshActiveWorkspace().catch(() => {})}>
        Refresh Active
      </button>
      <button
        onClick={() =>
          updateWorkspace(activeWorkspaceId, { name: 'Renamed WS' }).catch(() => {})
        }
      >
        Rename Active
      </button>
      <button onClick={() => clearWorkspaceState()}>Clear State</button>
    </div>
  );
};

const renderWithProviders = (
  authValue = { user: { id: 'u-123' }, isAuthenticated: true }
) => {
  return render(
    <AuthContext.Provider value={authValue}>
      <WorkspaceProvider>
        <WorkspaceConsumer />
      </WorkspaceProvider>
    </AuthContext.Provider>
  );
};

describe('WorkspaceProvider: Lifecycle, Active Restoration & Multi-Tenant State', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. initializes as IDLE when user is unauthenticated', () => {
    renderWithProviders({ user: null, isAuthenticated: false });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.IDLE);
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    expect(screen.getByTestId('activeId')).toHaveTextContent('none');
  });

  it('2. loads workspaces on mount and selects first workspace when no localStorage saved ID', async () => {
    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
      { id: 'ws-2', name: 'Beta Labs', slug: 'beta-labs', role: 'MEMBER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    // Wait for async load
    await screen.findByText('Alpha Corp');

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.READY);
    expect(screen.getByTestId('isReady')).toHaveTextContent('true');
    expect(screen.getByTestId('count')).toHaveTextContent('2');
    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-1');
    expect(screen.getByTestId('activeRole')).toHaveTextContent('OWNER');

    // Should persist active workspace to user-scoped localStorage
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBe('ws-1');
  });

  it('3. restores active workspace from user-scoped localStorage if valid', async () => {
    localStorage.setItem(getWorkspaceStorageKey('u-123'), 'ws-2');

    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
      { id: 'ws-2', name: 'Beta Labs', slug: 'beta-labs', role: 'MEMBER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Beta Labs');

    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-2');
    expect(screen.getByTestId('activeRole')).toHaveTextContent('MEMBER');
  });

  it('4. falls back to first workspace if localStorage saved ID is not in user memberships', async () => {
    localStorage.setItem(getWorkspaceStorageKey('u-123'), 'ws-alien');

    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Alpha Corp');

    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-1');
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBe('ws-1');
  });

  it('5. transitions to EMPTY state when user has zero workspaces and clears localStorage', async () => {
    localStorage.setItem(getWorkspaceStorageKey('u-123'), 'ws-stale');
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce([]);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.EMPTY);
    expect(screen.getByTestId('isEmpty')).toHaveTextContent('true');
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    expect(screen.getByTestId('activeId')).toHaveTextContent('none');
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBeNull();
  });

  it('6. selectWorkspace updates active workspace and persists to user-scoped localStorage', async () => {
    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
      { id: 'ws-2', name: 'Beta Labs', slug: 'beta-labs', role: 'MEMBER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Alpha Corp');

    // Click select WS 2
    act(() => {
      screen.getByText('Select WS 2').click();
    });

    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-2');
    expect(screen.getByTestId('activeName')).toHaveTextContent('Beta Labs');
    expect(screen.getByTestId('activeRole')).toHaveTextContent('MEMBER');
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBe('ws-2');
  });

  it('7. createWorkspace appends created workspace, sets active, and updates storage', async () => {
    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    const newWs = {
      id: 'ws-new',
      name: 'Brand New',
      slug: 'brand-new',
      role: 'OWNER',
    };
    vi.spyOn(workspaceApi, 'createWorkspace').mockResolvedValueOnce(newWs);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Alpha Corp');

    await act(async () => {
      screen.getByText('Create WS').click();
    });

    expect(screen.getByTestId('count')).toHaveTextContent('2');
    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-new');
    expect(screen.getByTestId('activeName')).toHaveTextContent('Brand New');
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBe('ws-new');
  });

  it('7b. createWorkspace cancels an in-flight initial loadWorkspaces so the new workspace stays selected', async () => {
    let resolveInitialLoad;
    let capturedSignal;
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockImplementationOnce(({ signal }) => {
      capturedSignal = signal;
      return new Promise(resolve => {
        resolveInitialLoad = resolve;
      });
    });

    const newWs = {
      id: 'ws-new',
      name: 'Brand New',
      slug: 'brand-new',
      role: 'OWNER',
    };
    vi.spyOn(workspaceApi, 'createWorkspace').mockResolvedValueOnce(newWs);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.LOADING);

    await act(async () => {
      screen.getByText('Create WS').click();
    });

    expect(capturedSignal.aborted).toBe(true);
    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-new');

    // Stale initial load resolves late with older workspace list
    await act(async () => {
      resolveInitialLoad([
        { id: 'ws-old', name: 'Old Corp', slug: 'old-corp', role: 'MEMBER' },
      ]);
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.READY);
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('activeId')).toHaveTextContent('ws-new');
    expect(screen.getByTestId('activeName')).toHaveTextContent('Brand New');
    expect(localStorage.getItem(getWorkspaceStorageKey('u-123'))).toBe('ws-new');
  });

  it('8. updateWorkspace modifies active workspace metadata in memory', async () => {
    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);
    vi.spyOn(workspaceApi, 'updateWorkspace').mockResolvedValueOnce({
      id: 'ws-1',
      name: 'Renamed WS',
      slug: 'alpha-corp',
      role: 'OWNER',
    });

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Alpha Corp');

    await act(async () => {
      screen.getByText('Rename Active').click();
    });

    expect(screen.getByTestId('activeName')).toHaveTextContent('Renamed WS');
  });

  it('9. clearWorkspaceState resets state to IDLE and wipes memory', async () => {
    const mockWorkspaces = [
      { id: 'ws-1', name: 'Alpha Corp', slug: 'alpha-corp', role: 'OWNER' },
    ];
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockResolvedValueOnce(mockWorkspaces);

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await screen.findByText('Alpha Corp');

    act(() => {
      screen.getByText('Clear State').click();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.IDLE);
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    expect(screen.getByTestId('activeId')).toHaveTextContent('none');
  });

  it('10. handles fetch error and sets status to ERROR', async () => {
    vi.spyOn(workspaceApi, 'getMyWorkspaces').mockRejectedValueOnce(
      new Error('Network connection failed')
    );

    renderWithProviders({ user: { id: 'u-123' }, isAuthenticated: true });

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('status')).toHaveTextContent(WORKSPACE_STATUS.ERROR);
    expect(screen.getByTestId('error')).toHaveTextContent('Network connection failed');
  });
});
