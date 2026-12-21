import env from './env.js';

const resolveUrl = () =>
  env.NODE_ENV === 'test' && env.TEST_DATABASE_URL
    ? env.TEST_DATABASE_URL
    : env.DATABASE_URL;

const shouldUseSsl = url => {
  if (env.PGSSL === 'true') return { rejectUnauthorized: true };
  if (env.PGSSL === 'false') return false;
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const sslMode = parsed.searchParams.get('sslmode');
    if (sslMode && sslMode !== 'disable') {
      return { rejectUnauthorized: true };
    }
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1';
    if (env.NODE_ENV === 'production' && !isLocal) {
      return { rejectUnauthorized: true };
    }
  } catch {
    return false;
  }
  return false;
};

const activeUrl = resolveUrl();

/**
 * TaskFlow 2.0 Database Configuration
 * Centralizes connection pool parameters, timeouts, TLS, and driver settings.
 * Compatible with Neon pooled (-pooler) and direct PostgreSQL 18 endpoints.
 */
export const databaseConfig = {
  url: activeUrl,
  ssl: shouldUseSsl(activeUrl),
  pool: {
    max: env.NODE_ENV === 'test' ? 2 : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    query_timeout: 30000,
  },
  transaction: {
    maxWait: 5000, // Maximum time Prisma Client waits to acquire a transaction
    timeout: 10000, // Maximum time the transaction can run before timing out
    maxRetries: 3, // Default retry attempts for transient concurrency errors
    backoffMs: 50, // Initial backoff delay for exponential retry
  },
};

export default databaseConfig;
