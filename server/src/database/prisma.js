import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import databaseConfig from '../config/database.config.js';
import logger from '../config/logger.js';
import env from '../config/env.js';

const { Pool } = pg;

let poolInstance = null;
let prismaInstance = null;

/**
 * Creates or retrieves the shared pg.Pool instance for database operations.
 */
export const getDatabasePool = (connectionString = databaseConfig.url) => {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString,
      // Prisma treats timestamp columns as UTC. Keep clock_timestamp() and
      // database defaults on the same clock even on non-UTC PostgreSQL hosts.
      options: '-c timezone=UTC',
      ...(databaseConfig.ssl ? { ssl: databaseConfig.ssl } : {}),
      max: databaseConfig.pool.max,
      idleTimeoutMillis: databaseConfig.pool.idleTimeoutMillis,
      connectionTimeoutMillis: databaseConfig.pool.connectionTimeoutMillis,
      query_timeout: databaseConfig.pool.query_timeout,
    });

    poolInstance.on('error', err => {
      logger.error({ err }, 'Unexpected error on idle PostgreSQL client pool');
    });
  }

  return poolInstance;
};

/**
 * Creates or retrieves the centralized PrismaClient instance configured with the PostgreSQL driver adapter.
 */
export const getPrismaClient = (customPool = null) => {
  if (!prismaInstance) {
    const pool = customPool || getDatabasePool();
    const adapter = new PrismaPg(pool);

    const logOptions =
      env.NODE_ENV === 'development'
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ]
        : [
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ];

    prismaInstance = new PrismaClient({
      adapter,
      log: logOptions,
    });

    if (env.NODE_ENV === 'development') {
      prismaInstance.$on('query', e => {
        logger.debug(
          {
            durationMs: e.duration,
            query: e.query,
          },
          'Prisma query executed'
        );
      });
    }
  }

  return prismaInstance;
};

/**
 * Explicit connection verification for startup readiness checks.
 */
export const connectPrisma = async () => {
  const client = getPrismaClient();
  await client.$connect();
  logger.info('Prisma Client connected successfully to PostgreSQL.');
  return client;
};

/**
 * Gracefully disconnects PrismaClient and closes the backing connection pool.
 */
export const disconnectPrisma = async () => {
  if (prismaInstance) {
    try {
      await prismaInstance.$disconnect();
      logger.info('Prisma Client disconnected.');
    } catch (err) {
      logger.error({ err }, 'Error during Prisma Client disconnect');
    } finally {
      prismaInstance = null;
    }
  }

  if (poolInstance) {
    try {
      await poolInstance.end();
      logger.info('PostgreSQL connection pool closed.');
    } catch (err) {
      logger.error({ err }, 'Error closing PostgreSQL connection pool');
    } finally {
      poolInstance = null;
    }
  }
};

export const prisma = getPrismaClient();
export default prisma;
