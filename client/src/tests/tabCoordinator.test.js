import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tabCoordinator, AUTH_EVENTS } from '../lib/security/tabCoordinator.js';

describe('TabCoordinator: Cross-Tab Coordination & Mutual Exclusion', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    tabCoordinator.destroy();
  });

  it('1. ignores messages sent by this same tab', () => {
    const listener = vi.fn();
    tabCoordinator.subscribe(listener);

    // Simulate BroadcastChannel receiving a message with the tab's own tabId
    tabCoordinator._handleMessage({
      data: {
        action: AUTH_EVENTS.LOGOUT,
        senderTabId: tabCoordinator.tabId,
        generation: 2,
        timestamp: Date.now(),
      },
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it('2. delivers valid coordination messages from other tabs and updates generation', () => {
    const listener = vi.fn();
    const unsubscribe = tabCoordinator.subscribe(listener);

    tabCoordinator._handleMessage({
      data: {
        action: AUTH_EVENTS.LOGIN,
        senderTabId: 'other_tab_456',
        generation: 10,
        timestamp: Date.now(),
        payload: { userId: 'user-123' },
      },
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUTH_EVENTS.LOGIN,
        senderTabId: 'other_tab_456',
        generation: 10,
      })
    );
    expect(tabCoordinator.generation).toBe(10);

    unsubscribe();
  });

  it('3. rejects invalid or malformed message structures', () => {
    const listener = vi.fn();
    tabCoordinator.subscribe(listener);

    tabCoordinator._handleMessage(null);
    tabCoordinator._handleMessage({ data: 'invalid-string' });
    tabCoordinator._handleMessage({
      data: { action: 'UNKNOWN_ACTION', senderTabId: 'other' },
    });
    tabCoordinator._handleMessage({
      data: { action: AUTH_EVENTS.LOGOUT, senderTabId: 123 },
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it('4. withRefreshLock reassesses session state before executing refresh', async () => {
    const refreshFn = vi.fn().mockResolvedValue('fresh.token');

    // Case A: tokenCheck returns true -> already refreshed, skip call
    const resultSkipped = await tabCoordinator.withRefreshLock(
      refreshFn,
      () => true // Token is already fresh
    );

    expect(resultSkipped).toBeNull();
    expect(refreshFn).not.toHaveBeenCalled();

    // Case B: tokenCheck returns false -> execute refresh
    const resultExecuted = await tabCoordinator.withRefreshLock(refreshFn, () => false);

    expect(resultExecuted).toBe('fresh.token');
    expect(refreshFn).toHaveBeenCalledTimes(1);
  });

  it('5. BroadcastChannel gracefully handles teardown and listener unsubscription', () => {
    const listener = vi.fn();
    const unsubscribe = tabCoordinator.subscribe(listener);

    unsubscribe();

    tabCoordinator._handleMessage({
      data: {
        action: AUTH_EVENTS.LOGOUT,
        senderTabId: 'other_tab_999',
        generation: 15,
        timestamp: Date.now(),
      },
    });

    expect(listener).not.toHaveBeenCalled();
  });
});
