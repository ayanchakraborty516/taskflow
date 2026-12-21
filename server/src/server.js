import http from 'http';
import app from './app.js';
import env from './config/env.js';
import logger from './config/logger.js';
import { closeDatabaseConnection } from './database/connection.js';
import { initRealtimeServer, closeRealtimeServer } from './realtime/socket.js';

const httpServer = http.createServer(app);
initRealtimeServer(httpServer);

const PORT = env.PORT;
const HOST = env.HOST || '0.0.0.0';

export const server = httpServer.listen(PORT, HOST, () => {
  logger.info(
    `TaskFlow 2.0 API server running in [${env.NODE_ENV}] mode on http://${HOST}:${PORT}`
  );
  logger.info(`Health check available at http://${HOST}:${PORT}/api/v1/health`);
  logger.info(`Readiness check available at http://${HOST}:${PORT}/api/v1/ready`);
});

let isShuttingDown = false;

const gracefulShutdown = async (signal, exitCode = 0) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info(`Received ${signal}. Initiating graceful shutdown...`);

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10 seconds. Forcing process exit.');
    server.closeAllConnections?.();
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    logger.info('HTTP server closed.');

    try {
      await closeRealtimeServer();
      await closeDatabaseConnection();
      logger.info('Graceful shutdown completed successfully.');
      clearTimeout(forceTimer);
      process.exit(exitCode);
    } catch (err) {
      logger.error({ err }, 'Error during database disconnection during shutdown');
      clearTimeout(forceTimer);
      process.exit(1);
    }
  });

  server.closeIdleConnections?.();
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));

process.on('unhandledRejection', reason => {
  logger.fatal({ reason }, 'Unhandled Promise Rejection detected. Shutting down.');
  gracefulShutdown('unhandledRejection', 1);
});

process.on('uncaughtException', error => {
  logger.fatal({ error }, 'Uncaught Exception detected! Terminating process.');
  gracefulShutdown('uncaughtException', 1);
});

export default server;
