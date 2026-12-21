import { Server } from 'socket.io';
import { isOriginAllowed } from '../config/cors.js';
import logger from '../config/logger.js';
import tokenService from '../modules/auth/token.service.js';
import { isRotatedSession } from '../modules/auth/sessionState.js';
import { getPrismaClient } from '../database/prisma.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let ioInstance = null;

/**
 * Verifies an active session and user against PostgreSQL for Socket.IO handshakes.
 */
const authenticateSocketHandshake = async (socket, next) => {
  try {
    const rawToken =
      socket.handshake.auth?.token ||
      (typeof socket.handshake.headers?.authorization === 'string' &&
      socket.handshake.headers.authorization.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7)
        : null);

    if (!rawToken) {
      return next(new Error('UNAUTHORIZED'));
    }

    const payload = tokenService.verifyAccessToken(rawToken);
    const prisma = getPrismaClient();
    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      include: {
        family: { select: { userId: true, revokedAt: true, expiresAt: true } },
        user: { select: { id: true, isActive: true, displayName: true } },
      },
    });

    if (session?.userId === payload.sub && isRotatedSession(session)) {
      return next(new Error('SESSION_ROTATED'));
    }

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      new Date() > new Date(session.expiresAt) ||
      session.family?.userId !== payload.sub ||
      session.family.revokedAt ||
      new Date() > new Date(session.family.expiresAt) ||
      !session.user ||
      !session.user.isActive
    ) {
      return next(new Error('SESSION_REVOKED'));
    }

    socket.data.user = {
      id: session.user.id,
      sessionId: session.id,
      familyId: session.familyId,
      displayName: session.user.displayName,
    };

    return next();
  } catch (error) {
    if (error.code === 'TOKEN_EXPIRED') return next(new Error('TOKEN_EXPIRED'));
    return next(new Error('UNAUTHORIZED'));
  }
};

/**
 * Initializes the Socket.IO realtime server on top of the existing HTTP server.
 * All room subscriptions are DB-authorized and fail closed.
 */
export const initRealtimeServer = httpServer => {
  if (ioInstance) return ioInstance;

  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error('FORBIDDEN_ORIGIN'), false);
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance.use(authenticateSocketHandshake);

  ioInstance.on('connection', socket => {
    const userId = socket.data.user.id;
    socket.join(`user:${userId}`);

    socket.on('join:workspace', async (payload, ack) => {
      try {
        const workspaceId = payload?.workspaceId;
        if (typeof workspaceId !== 'string' || !UUID_REGEX.test(workspaceId)) {
          return ack?.({ ok: false, error: 'INVALID_ID' });
        }

        const prisma = getPrismaClient();
        const membership = await prisma.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { role: true },
        });
        if (!membership) {
          return ack?.({ ok: false, error: 'NOT_FOUND' });
        }

        await socket.join(`workspace:${workspaceId}`);
        return ack?.({ ok: true });
      } catch (err) {
        logger.warn({ err: err.message }, 'Socket join:workspace failed');
        return ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('leave:workspace', payload => {
      const workspaceId = payload?.workspaceId;
      if (typeof workspaceId === 'string' && UUID_REGEX.test(workspaceId)) {
        socket.leave(`workspace:${workspaceId}`);
      }
    });

    socket.on('join:project', async (payload, ack) => {
      try {
        const { workspaceId, projectId } = payload || {};
        if (
          typeof workspaceId !== 'string' ||
          !UUID_REGEX.test(workspaceId) ||
          typeof projectId !== 'string' ||
          !UUID_REGEX.test(projectId)
        ) {
          return ack?.({ ok: false, error: 'INVALID_ID' });
        }

        const prisma = getPrismaClient();
        const wsMember = await prisma.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { role: true },
        });
        if (!wsMember) {
          return ack?.({ ok: false, error: 'NOT_FOUND' });
        }

        const project = await prisma.project.findFirst({
          where: { id: projectId, workspaceId },
          select: { id: true },
        });
        if (!project) {
          return ack?.({ ok: false, error: 'NOT_FOUND' });
        }

        const isWsAdmin = wsMember.role === 'OWNER' || wsMember.role === 'ADMIN';
        if (!isWsAdmin) {
          const projMember = await prisma.projectMember.findFirst({
            where: { workspaceId, projectId, userId },
            select: { role: true },
          });
          if (!projMember) {
            return ack?.({ ok: false, error: 'NOT_FOUND' });
          }
        }

        await socket.join(`project:${projectId}`);
        return ack?.({ ok: true });
      } catch (err) {
        logger.warn({ err: err.message }, 'Socket join:project failed');
        return ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('leave:project', payload => {
      const projectId = payload?.projectId;
      if (typeof projectId === 'string' && UUID_REGEX.test(projectId)) {
        socket.leave(`project:${projectId}`);
      }
    });
  });

  logger.info('Socket.IO realtime server initialized.');
  return ioInstance;
};

export const getIO = () => ioInstance;

export const emitProjectEvent = (projectId, event, payload) => {
  if (!ioInstance || !projectId) return;
  ioInstance.to(`project:${projectId}`).emit(event, payload);
};

export const emitWorkspaceEvent = (workspaceId, event, payload) => {
  if (!ioInstance || !workspaceId) return;
  ioInstance.to(`workspace:${workspaceId}`).emit(event, payload);
};

export const emitUserEvent = (userId, event, payload) => {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
};

/**
 * Disconnects all active sockets matching a predicate after notifying the client.
 */
const disconnectMatchingSockets = (predicate, reason = 'SESSION_REVOKED') => {
  if (!ioInstance) return 0;
  let count = 0;
  for (const socket of ioInstance.sockets.sockets.values()) {
    if (predicate(socket)) {
      socket.emit('session:revoked', { reason });
      socket.disconnect(true);
      count += 1;
    }
  }
  return count;
};

/**
 * Disconnects all active sockets belonging to a specific user (e.g. logout-all,
 * password reset/change, account deactivation).
 */
export const disconnectUserSockets = (userId, reason = 'SESSION_REVOKED') => {
  if (!userId) return 0;
  return disconnectMatchingSockets(socket => socket.data?.user?.id === userId, reason);
};

/**
 * Disconnects all active sockets belonging to a specific session family
 * (e.g. single-device logout or replay detection), preserving other devices.
 */
export const disconnectSessionFamilySockets = (familyId, reason = 'SESSION_REVOKED') => {
  if (!familyId) return 0;
  return disconnectMatchingSockets(
    socket => socket.data?.user?.familyId === familyId,
    reason
  );
};

/**
 * Disconnects all active sockets bound to a specific session ID.
 */
export const disconnectSessionSockets = (sessionId, reason = 'SESSION_REVOKED') => {
  if (!sessionId) return 0;
  return disconnectMatchingSockets(
    socket => socket.data?.user?.sessionId === sessionId,
    reason
  );
};

/**
 * Removes a user's active sockets from a project room after membership removal.
 */
export const evictUserFromProjectRoom = (userId, projectId) => {
  if (!ioInstance || !userId || !projectId) return 0;
  let count = 0;
  for (const socket of ioInstance.sockets.sockets.values()) {
    if (socket.data?.user?.id === userId) {
      socket.leave(`project:${projectId}`);
      count += 1;
    }
  }
  return count;
};

/**
 * Removes a user's active sockets from a workspace room and all provided project
 * rooms after workspace membership removal or voluntary departure.
 */
export const evictUserFromWorkspaceRoom = (userId, workspaceId, projectIds = []) => {
  if (!ioInstance || !userId || !workspaceId) return 0;
  let count = 0;
  for (const socket of ioInstance.sockets.sockets.values()) {
    if (socket.data?.user?.id === userId) {
      socket.leave(`workspace:${workspaceId}`);
      for (const projectId of projectIds) {
        if (projectId) socket.leave(`project:${projectId}`);
      }
      count += 1;
    }
  }
  return count;
};

export const closeRealtimeServer = async () => {
  if (!ioInstance) return;
  await new Promise(resolve => {
    ioInstance.close(() => {
      ioInstance = null;
      resolve();
    });
  });
};

export default {
  initRealtimeServer,
  getIO,
  emitProjectEvent,
  emitWorkspaceEvent,
  emitUserEvent,
  disconnectUserSockets,
  disconnectSessionFamilySockets,
  disconnectSessionSockets,
  evictUserFromProjectRoom,
  evictUserFromWorkspaceRoom,
  closeRealtimeServer,
};
