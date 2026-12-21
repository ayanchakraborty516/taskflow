import { io } from 'socket.io-client';
import { tokenStore } from '../security/tokenStore.js';
import { API_BASE_URL, apiClient } from '../api/apiClient.js';

let socketInstance = null;

const resolveSocketOrigin = () => {
  const explicit = import.meta.env?.VITE_SOCKET_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  if (API_BASE_URL.startsWith('http')) {
    try {
      return new URL(API_BASE_URL).origin;
    } catch {
      return window.location.origin;
    }
  }
  return window.location.origin;
};

/**
 * Retrieves or initializes the authenticated Socket.IO client.
 * Never connects without an in-memory access JWT.
 */
export const getSocket = () => {
  if (!tokenStore.hasAccessToken()) return null;

  if (socketInstance) {
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  let handshakeEpoch;
  let retried = false;
  const socket = io(resolveSocketOrigin(), {
    auth: callback => {
      handshakeEpoch = tokenStore.getEpoch();
      callback({ token: tokenStore.getAccessToken() });
    },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
    autoConnect: true,
  });
  socketInstance = socket;
  socket.on('connect', () => {
    retried = false;
  });
  socket.on('connect_error', async error => {
    const rotated = error.message === 'SESSION_ROTATED';
    if (!rotated && error.message !== 'TOKEN_EXPIRED') return;
    if (retried || socket !== socketInstance || !tokenStore.hasAccessToken()) return;
    retried = true;
    try {
      // An HTTP request may already have recovered this handshake's JWT.
      if (handshakeEpoch === tokenStore.getEpoch()) {
        await apiClient.executeSingleFlightRefresh(
          rotated ? tokenStore.getAccessToken() : null
        );
      }
      if (socket === socketInstance && tokenStore.hasAccessToken()) socket.connect();
    } catch {
      // Fatal session errors are handled by the shared API client.
    }
  });
  return socket;
};

export const disconnectSocket = () => {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
};

export default {
  getSocket,
  disconnectSocket,
};
