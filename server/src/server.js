import http from 'http';
import app from './app.js';
import env from './config/env.js';
import logger from './config/logger.js';
import { closeDatabaseConnection } from './database/connection.js';

const httpServer = http.createServer(app);

const PORT = env.PORT;
const HOST = '0.0.0.0';

export const server = httpServer.listen(PORT, HOST, () => {
  logger.info(
    `TaskFlow 2.0 API server running in [${env.NODE_ENV}] mode on http://${HOST}:${PORT}`
  );
  logger.info(`Health check available at http://${HOST}:${PORT}/api/v1/health`);
  logger.info(`Readiness check available at http://${HOST}:${PORT}/api/v1/ready`);
});

const gracefulShutdown = async signal => {
  logger.info(`Received ${signal}. Initiating graceful shutdown...`);

  // Stop accepting incoming connections
  server.close(async () => {
    logger.info('HTTP server closed.');

    try {
      // Disconnect PostgreSQL pool
      await closeDatabaseConnection();
      logger.info('Graceful shutdown completed successfully.');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during database disconnection during shutdown');
      process.exit(1);
    }
  });

  // Force close after 10 seconds if lingering connections prevent clean exit
  setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10 seconds. Forcing process exit.');
    process.exit(1);
  }, 10000).unref();
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', reason => {
  logger.error({ reason }, 'Unhandled Promise Rejection detected');
});

process.on('uncaughtException', error => {
  logger.fatal({ error }, 'Uncaught Exception detected! Terminating process.');
  process.exit(1);
});

export default server;
