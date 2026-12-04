import http from 'http';
import app from './app.js';
import env from './config/env.config.js';
import logger from './utils/logger.util.js';
import { initSocketServer } from './sockets/socket.server.js';
import { connectDatabase, disconnectDatabase } from './database/prisma.client.js';
import { initJobs } from './jobs/index.js';

const httpServer = http.createServer(app);

// Initialize real-time Socket.IO server
const io = initSocketServer(httpServer);
let stopJobs = () => {};
let shuttingDown = false;
httpServer.requestTimeout = 30000;
httpServer.headersTimeout = 70000;
httpServer.keepAliveTimeout = 65000;

const PORT = env.PORT || 5000;
const HOST = '0.0.0.0';

const server = httpServer;
try {
  await connectDatabase();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, HOST, resolve);
  });
  stopJobs = initJobs();
  logger.info({ port: PORT, mode: env.NODE_ENV }, 'TaskFlow is ready');
} catch (err) {
  logger.fatal({ err }, 'Startup failed');
  await disconnectDatabase();
  process.exit(1);
}

// Graceful shutdown management
const gracefulShutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  stopJobs();
  logger.info(`Received ${signal}. Starting graceful shutdown...`);
  const timeout = setTimeout(() => {
    logger.error('Shutdown timed out');
    process.exit(1);
  }, 10000).unref();
  try {
    // Close upgraded sockets before waiting for the HTTP listener to drain.
    await new Promise((resolve) => io.close(resolve));
    await disconnectDatabase();
    clearTimeout(timeout);
    process.exit(exitCode);
  } catch (err) {
    logger.error({ err }, 'Shutdown failed');
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled rejection');
  gracefulShutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  logger.fatal({ error }, 'Uncaught Exception detected! Exiting...');
  gracefulShutdown('uncaughtException', 1);
});

export default server;

