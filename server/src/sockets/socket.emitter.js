import { getIO } from './socket.server.js';
import { getWorkspaceRoomName, canAccessWorkspace } from './workspace.room.js';
import logger from '../utils/logger.util.js';

export const emitToWorkspace = async (workspaceId, eventName, payload) => {
  try {
    const io = getIO();
    const room = getWorkspaceRoomName(workspaceId);
    const sockets = await io.in(room).fetchSockets();
    await Promise.all(sockets.map(async (socket) => {
      try {
        if (await canAccessWorkspace(socket, workspaceId)) socket.emit(eventName, payload);
        else await socket.leave(room);
      } catch { await socket.leave(room); }
    }));
    logger.debug({ room, eventName }, 'Emitted socket event to workspace');
  } catch (error) {
    logger.warn({ error: error.message, eventName }, 'Failed to emit socket event');
  }
};

