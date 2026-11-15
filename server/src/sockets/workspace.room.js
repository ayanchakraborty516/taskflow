import logger from '../utils/logger.util.js';
import prisma from '../database/prisma.client.js';
import { authenticateToken } from '../middlewares/auth.middleware.js';

export const getWorkspaceRoomName = (workspaceId) => `workspace:${workspaceId}`;

export const canAccessWorkspace = async (socket, workspaceId) => {
  if (typeof workspaceId !== 'string' || !workspaceId) return false;
  const user = await authenticateToken(socket.data.token);
  return !!await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: user.id } } });
};

export const handleWorkspaceJoin = async (socket, data, ack) => {
  const workspaceId = data?.workspaceId;
  if (!await canAccessWorkspace(socket, workspaceId)) {
    if (typeof ack === 'function') ack({ success: false, message: 'Workspace access denied.' });
    return;
  }
  if (socket.rooms.size >= 25) return;
  const roomName = getWorkspaceRoomName(workspaceId);
  await socket.join(roomName);
  if (typeof ack === 'function') ack({ success: true });
  logger.debug({ socketId: socket.id, roomName }, 'Socket joined workspace room');
};

export const handleWorkspaceLeave = (socket, data) => {
  const workspaceId = data?.workspaceId;
  if (typeof workspaceId !== 'string' || !workspaceId) return;
  const roomName = getWorkspaceRoomName(workspaceId);
  socket.leave(roomName);
  logger.debug({ socketId: socket.id, roomName }, 'Socket left workspace room');
};

