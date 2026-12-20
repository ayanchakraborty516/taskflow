import { getPrismaClient } from './prisma.js';
import logger from '../config/logger.js';

/**
 * Checks PostgreSQL database reachability and query latency via Prisma Client.
 * Non-destructive and safe for production health monitoring.
 *
 * @param {PrismaClient} [customClient] - Optional Prisma client override
 * @returns {Promise<{ isReady: boolean, latencyMs?: number, error?: string, timestamp: string }>}
 */
export const checkDatabaseHealth = async (customClient = null) => {
  const client = customClient || getPrismaClient();
  const start = Date.now();
  const timestamp = new Date().toISOString();

  try {
    // Lightweight, read-only readiness check
    await client.$queryRaw`SELECT 1 AS readiness_check`;
    const latencyMs = Date.now() - start;

    return {
      isReady: true,
      latencyMs,
      timestamp,
    };
  } catch (error) {
    logger.warn({ err: error.message }, 'Database health check failed');
    return {
      isReady: false,
      error: error.message,
      timestamp,
    };
  }
};

export default {
  checkDatabaseHealth,
};
