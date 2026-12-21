import { describe, expect, it, vi, afterEach } from 'vitest';
import { io } from 'socket.io-client';
import { apiClient } from '../lib/api/apiClient.js';
import { tokenStore } from '../lib/security/tokenStore.js';
import { disconnectSocket, getSocket } from '../lib/realtime/socketClient.js';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

describe('Realtime session recovery', () => {
  afterEach(() => {
    disconnectSocket();
    tokenStore.clearAccessToken();
    vi.restoreAllMocks();
  });

  it('uses current credentials on reconnect and retries a rotated session only once', async () => {
    const listeners = {};
    const socket = {
      on: (event, handler) => {
        listeners[event] = handler;
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      removeAllListeners: vi.fn(),
    };
    io.mockReturnValue(socket);
    const refresh = vi
      .spyOn(apiClient, 'executeSingleFlightRefresh')
      .mockImplementation(async () => {
        tokenStore.setAccessToken('replacement');
        return 'replacement';
      });

    expect(getSocket()).toBeNull();
    tokenStore.setAccessToken('previous');
    expect(getSocket()).toBe(socket);
    const { auth } = io.mock.calls[0][1];
    const send = vi.fn();
    auth(send);
    expect(send).toHaveBeenCalledWith({ token: 'previous' });
    await listeners.connect_error(new Error('SESSION_ROTATED'));
    expect(refresh).toHaveBeenCalledWith('previous');
    auth(send);
    expect(send).toHaveBeenLastCalledWith({ token: 'replacement' });
    await listeners.connect_error(new Error('SESSION_ROTATED'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    listeners.connect();
    await listeners.connect_error(new Error('SESSION_REVOKED'));
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });
});
