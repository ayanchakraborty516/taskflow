import databaseConfig from '../config/database.config.js';
import logger from '../config/logger.js';
import { getPrismaClient } from './prisma.js';

/**
 * Transient database error codes that indicate a temporary conflict or connectivity blip
 * where retrying an idempotent transaction is safe and recommended.
 */
const TRANSIENT_PG_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '08006', // connection_failure
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '57P01', // admin_shutdown
]);

const TRANSIENT_PRISMA_CODES = new Set([
  'P2024', // Timed out fetching a new connection from the pool
  'P2034', // Transaction failed due to a write conflict or a deadlock
]);

/**
 * Determines whether a given database error is a transient error.
 */
export const isTransientDatabaseError = error => {
  if (!error) return false;

  if (error.code && TRANSIENT_PRISMA_CODES.has(error.code)) {
    return true;
  }

  // Check underlying PostgreSQL error if nested or present
  const pgCode = error.rawCode || error.code || error.meta?.code;
  if (pgCode && TRANSIENT_PG_CODES.has(String(pgCode))) {
    return true;
  }

  const message = (error.message || '').toLowerCase();
  if (
    message.includes('deadlock detected') ||
    message.includes('could not serialize access') ||
    message.includes('write conflict') ||
    message.includes('connection terminated')
  ) {
    return true;
  }

  return false;
};

/**
 * Sleep helper with exponential backoff and jitter.
 */
const sleep = (baseMs, attempt) => {
  const exp = Math.min(baseMs * Math.pow(2, attempt), 2000);
  const jitter = Math.random() * (exp * 0.2);
  return new Promise(resolve => setTimeout(resolve, exp + jitter));
};

/**
 * Executes an interactive transaction using Prisma Client.
 *
 * @param {Function} callback - Async function receiving transaction client `tx`
 * @param {Object} options - Transaction options
 * @param {number} [options.maxWait] - Max wait time to acquire transaction (ms)
 * @param {number} [options.timeout] - Max transaction lifetime (ms)
 * @param {string} [options.isolationLevel] - 'ReadCommitted' | 'RepeatableRead' | 'Serializable'
 * @param {boolean} [options.retryOnTransient=false] - Only enable for idempotent operations
 * @param {number} [options.maxRetries=3] - Maximum retry attempts if retryOnTransient is true
 * @param {PrismaClient} [options.client] - Optional custom PrismaClient instance
 */
export const executeTransaction = async (callback, options = {}) => {
  const {
    maxWait = databaseConfig.transaction.maxWait,
    timeout = databaseConfig.transaction.timeout,
    isolationLevel,
    retryOnTransient = false,
    maxRetries = databaseConfig.transaction.maxRetries,
    client = getPrismaClient(),
  } = options;

  let attempt = 0;

  while (true) {
    try {
      return await client.$transaction(
        async tx => {
          return await callback(tx);
        },
        {
          maxWait,
          timeout,
          ...(isolationLevel ? { isolationLevel } : {}),
        }
      );
    } catch (error) {
      attempt++;

      if (retryOnTransient && attempt <= maxRetries && isTransientDatabaseError(error)) {
        logger.warn(
          {
            attempt,
            maxRetries,
            error: error.message,
            code: error.code,
          },
          'Transient database error encountered in transaction. Retrying with backoff...'
        );

        await sleep(databaseConfig.transaction.backoffMs, attempt);
        continue;
      }

      throw error;
    }
  }
};

/**
 * Executes an explicitly idempotent transaction with automatic retry on transient failures.
 */
export const executeIdempotentTransaction = (callback, options = {}) => {
  return executeTransaction(callback, { ...options, retryOnTransient: true });
};

export default {
  executeTransaction,
  executeIdempotentTransaction,
  isTransientDatabaseError,
};
