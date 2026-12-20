import pg from 'pg';
import env from '../config/env.js';
import logger from '../config/logger.js';
import { disconnectPrisma } from './prisma.js';

const { Pool } = pg;

let poolInstance = null;

export const getDatabasePool = () => {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      max: env.NODE_ENV === 'test' ? 2 : 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 3000,
    });

    poolInstance.on('error', err => {
      logger.error({ err }, 'Unexpected idle PostgreSQL client error');
    });
  }

  return poolInstance;
};

/**
 * Checks whether PostgreSQL is reachable and ready to receive queries.
 * Safe and non-destructive: executes a lightweight `SELECT 1`.
 */
export const checkDatabaseReadiness = async (customPool = null) => {
  const pool = customPool || getDatabasePool();
  const start = Date.now();

  try {
    const client = await pool.connect();
    try {
      await client.query('SELECT 1 AS readiness_check;');
      const latencyMs = Date.now() - start;
      return {
        isReady: true,
        latencyMs,
      };
    } finally {
      client.release();
    }
  } catch (error) {
    logger.warn({ error: error.message }, 'Database readiness check failed');
    return {
      isReady: false,
      error: error.message,
    };
  }
};

/**
 * Gracefully shuts down the PostgreSQL connection pool.
 */
export const closeDatabaseConnection = async () => {
  await disconnectPrisma();

  if (poolInstance) {
    try {
      await poolInstance.end();
      logger.info('PostgreSQL connection pool closed successfully.');
    } catch (err) {
      logger.error({ err }, 'Error closing PostgreSQL connection pool');
    } finally {
      poolInstance = null;
    }
  }
};

export default {
  getDatabasePool,
  checkDatabaseReadiness,
  closeDatabaseConnection,
};
