import { getDatabasePool, disconnectPrisma } from './prisma.js';
import { checkDatabaseHealth } from './health.js';

/**
 * Unified database connection helpers.
 * Reuses the single shared pg.Pool managed by prisma.js (honoring TEST_DATABASE_URL and SSL).
 */
export { getDatabasePool };

/**
 * Checks whether PostgreSQL is reachable and ready to receive queries.
 * Safe and non-destructive: executes a lightweight `SELECT 1`.
 */
export const checkDatabaseReadiness = async (customPool = null) => {
  if (customPool) {
    const start = Date.now();
    try {
      const client = await customPool.connect();
      try {
        await client.query('SELECT 1 AS readiness_check;');
        return { isReady: true, latencyMs: Date.now() - start };
      } finally {
        client.release();
      }
    } catch (error) {
      return { isReady: false, error: error.message };
    }
  }
  const health = await checkDatabaseHealth();
  return {
    isReady: health.isReady,
    ...(health.latencyMs !== undefined ? { latencyMs: health.latencyMs } : {}),
    ...(health.error ? { error: health.error } : {}),
  };
};

/**
 * Gracefully shuts down the shared PrismaClient and backing PostgreSQL pool.
 */
export const closeDatabaseConnection = async () => {
  await disconnectPrisma();
};

export default {
  getDatabasePool,
  checkDatabaseReadiness,
  closeDatabaseConnection,
};
