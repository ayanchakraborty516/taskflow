import AppError from './AppError.js';

/**
 * Maps Prisma and PostgreSQL database errors to structured, sanitized AppError instances.
 * Prevents leaking raw internal table structures or connection details to API clients.
 *
 * @param {Error} error - The caught error
 * @returns {AppError} - Sanitized AppError
 */
export const handleDatabaseError = error => {
  // If it's already an operational AppError, return directly
  if (error instanceof AppError) {
    return error;
  }

  // Handle Prisma Known Request Errors
  if (error.code) {
    switch (error.code) {
      case 'P2002': {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(', ')
          : error.meta?.target || 'field';
        return new AppError(
          `Unique constraint violation: A record with this ${target} already exists.`,
          409,
          'DUPLICATE_RECORD',
          { target: error.meta?.target }
        );
      }

      case 'P2003': {
        const fieldName = error.meta?.field_name || error.meta?.modelName || 'relation';
        return new AppError(
          `Foreign key constraint violation: Referenced resource does not exist or crosses tenant boundaries.`,
          400,
          'INVALID_RELATION',
          { field: fieldName }
        );
      }

      case 'P2025': {
        return new AppError(
          error.meta?.cause || 'The requested record was not found or has been removed.',
          404,
          'RECORD_NOT_FOUND'
        );
      }

      case 'P2000': {
        return new AppError(
          `Provided value is too long for column: ${error.meta?.column_name || 'unknown'}`,
          400,
          'VALUE_TOO_LONG'
        );
      }

      case 'P2006': {
        return new AppError(
          `Invalid value provided for field: ${error.meta?.field_name || 'unknown'}`,
          400,
          'INVALID_FIELD_VALUE'
        );
      }

      case 'P2024': {
        return new AppError(
          'Database connection timed out. Please try again shortly.',
          503,
          'DATABASE_TIMEOUT'
        );
      }

      case 'P2034': {
        return new AppError(
          'Transaction conflict encountered. Please retry the operation.',
          409,
          'TRANSACTION_CONFLICT'
        );
      }

      default:
        break;
    }
  }

  // Handle native PostgreSQL error codes if present
  const pgCode = error.rawCode || error.code || error.meta?.code;
  if (pgCode === '23514') {
    // check_violation
    return new AppError(
      'Database validation check failed: values violate business integrity rules.',
      400,
      'CHECK_CONSTRAINT_VIOLATION'
    );
  }

  if (pgCode === '23503') {
    // foreign_key_violation
    return new AppError(
      'Foreign key constraint violation: referenced entity does not exist or tenant boundary violated.',
      400,
      'FOREIGN_KEY_VIOLATION'
    );
  }

  if (pgCode === '23505') {
    // unique_violation
    return new AppError(
      'Unique constraint violation: duplicate record detected.',
      409,
      'DUPLICATE_RECORD'
    );
  }

  return new AppError(
    'An unexpected database error occurred.',
    500,
    'DATABASE_ERROR',
    process.env.NODE_ENV === 'development' ? { message: error.message } : null
  );
};

export default {
  handleDatabaseError,
};
