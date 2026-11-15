import { Server } from 'socket.io';
import corsOptions from '../config/cors.config.js';
import logger from '../utils/logger.util.js';
import { SOCKET_EVENTS } from '../constants/events.constant.js';
import { handleWorkspaceJoin, handleWorkspaceLeave } from './workspace.room.js';
import { authenticateToken } from '../middlewares/auth.middleware.js';
import { isAllowedOrigin } from '../config/cors.config.js';

let ioInstance = null;

export const initSocketServer = (httpServer) => {
  ioInstance = new Server(httpServer, {
    cors: corsOptions,
    pingTimeout: 60000,
    pingInterval: 25000,
    maxHttpBufferSize: 256 * 1024,
    allowRequest: (req, callback) => callback(null, !req.headers.origin || isAllowedOrigin(req.headers.origin)),
  });

  ioInstance.use(async (socket, next) => {
    try {
      const cookie = socket.handshake.headers.cookie?.split(';').map((value) => value.trim()).find((value) => value.startsWith('token='));
      socket.data.token = socket.handshake.auth?.token || (cookie ? decodeURIComponent(cookie.slice(6)) : null);
      socket.data.user = await authenticateToken(socket.data.token);
      next();
    } catch { next(new Error('Authentication required.')); }
  });

  ioInstance.on('connection', (socket) => {
    logger.debug({ socketId: socket.id }, 'Socket client connected');

    socket.on(SOCKET_EVENTS.JOIN_WORKSPACE, (data, ack) => {
      handleWorkspaceJoin(socket, data, ack).catch(() => { if (typeof ack === 'function') ack({ success: false }); });
    });

    socket.on(SOCKET_EVENTS.LEAVE_WORKSPACE, (data) => {
      handleWorkspaceLeave(socket, data);
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason }, 'Socket client disconnected');
    });
  });

  logger.info('Socket.IO real-time server initialized.');
  return ioInstance;
};

export const getIO = () => {
  if (!ioInstance) {
    throw new Error('Socket.IO has not been initialized yet.');
  }
  return ioInstance;
};

export default { initSocketServer, getIO };

