import env from './env.js';

/**
 * TaskFlow 2.0 Database Configuration
 * Centralizes connection pool parameters, timeouts, and driver settings.
 */
export const databaseConfig = {
  url:
    env.NODE_ENV === 'test' && env.TEST_DATABASE_URL
      ? env.TEST_DATABASE_URL
      : env.DATABASE_URL,
  testUrl: env.TEST_DATABASE_URL || env.DATABASE_URL,
  pool: {
    max: env.NODE_ENV === 'test' ? 2 : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  },
  transaction: {
    maxWait: 5000, // Maximum time Prisma Client waits to acquire a transaction
    timeout: 10000, // Maximum time the transaction can run before timing out
    maxRetries: 3, // Default retry attempts for transient concurrency errors
    backoffMs: 50, // Initial backoff delay for exponential retry
  },
};

export default databaseConfig;
