import AppError from './AppError.js';
import env from '../config/env.js';

const isPrismaOrPgError = error => {
  if (!error) return false;
  if (typeof error.code === 'string' && /^P2\d{3}$/.test(error.code)) return true;
  if (typeof error.rawCode === 'string' && /^[0-9A-Z]{5}$/.test(error.rawCode)) {
    return true;
  }
  if (typeof error.meta?.code === 'string' && /^[0-9A-Z]{5}$/.test(error.meta.code)) {
    return true;
  }
  if (
    typeof error.code === 'string' &&
    /^(22|23|40|55|57)[0-9A-Z]{3}$/.test(error.code)
  ) {
    return true;
  }
  return error.name === 'PrismaClientKnownRequestError';
};

/**
 * Maps Prisma and PostgreSQL database errors to structured, sanitized AppError instances.
 * Never leaks raw internal table structures, column metadata, or connection details in production.
 *
 * @param {Error} error - The caught error
 * @returns {AppError} - Sanitized AppError
 */
export const handleDatabaseError = error => {
  if (error instanceof AppError) {
    return error;
  }

  const isDev = env.NODE_ENV === 'development';

  // Handle Prisma Known Request Errors
  if (error?.code) {
    switch (error.code) {
      case 'P2002': {
        return new AppError(
          'A record with the provided unique value already exists.',
          409,
          'DUPLICATE_RECORD',
          isDev && error.meta?.target ? { target: error.meta.target } : null
        );
      }

      case 'P2003': {
        return new AppError(
          'Referenced resource does not exist or crosses tenant boundaries.',
          400,
          'INVALID_RELATION'
        );
      }

      case 'P2025': {
        return new AppError(
          'The requested record was not found or has been removed.',
          404,
          'RECORD_NOT_FOUND'
        );
      }

      case 'P2000': {
        return new AppError(
          'Provided value exceeds the allowed maximum length.',
          400,
          'VALUE_TOO_LONG'
        );
      }

      case 'P2006':
      case 'P2007': {
        return new AppError(
          'Invalid value provided for one or more fields.',
          400,
          'INVALID_FIELD_VALUE'
        );
      }

      case 'P2023': {
        return new AppError('Invalid identifier format.', 400, 'VALIDATION_ERROR');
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

      case 'P2010': {
        const rawCode = error.meta?.code;
        if (rawCode === '22P02' || rawCode === '22021') {
          return new AppError('Invalid input format.', 400, 'VALIDATION_ERROR');
        }
        if (rawCode === '22003') {
          return new AppError(
            'Numeric value out of allowed range.',
            400,
            'NUMERIC_OVERFLOW'
          );
        }
        if (rawCode === '23505') {
          return new AppError('Duplicate record detected.', 409, 'DUPLICATE_RECORD');
        }
        if (rawCode === '23503') {
          return new AppError(
            'Referenced resource does not exist or crosses tenant boundaries.',
            400,
            'INVALID_RELATION'
          );
        }
        if (rawCode === '23514') {
          return new AppError(
            'Values violate integrity rules.',
            400,
            'CHECK_CONSTRAINT_VIOLATION'
          );
        }
        if (rawCode === '40001' || rawCode === '40P01') {
          return new AppError(
            'Transaction conflict encountered. Please retry.',
            409,
            'TRANSACTION_CONFLICT'
          );
        }
        break;
      }

      default:
        break;
    }
  }

  const pgCode = error?.rawCode || error?.code || error?.meta?.code;
  switch (pgCode) {
    case '22P02':
    case '22021':
      return new AppError('Invalid input format.', 400, 'VALIDATION_ERROR');
    case '22003':
      return new AppError('Numeric value out of allowed range.', 400, 'NUMERIC_OVERFLOW');
    case '23514':
      return new AppError(
        'Values violate business integrity rules.',
        400,
        'CHECK_CONSTRAINT_VIOLATION'
      );
    case '23503':
      return new AppError(
        'Referenced entity does not exist or tenant boundary violated.',
        400,
        'FOREIGN_KEY_VIOLATION'
      );
    case '23505':
      return new AppError('Duplicate record detected.', 409, 'DUPLICATE_RECORD');
    case '40001':
    case '40P01':
      return new AppError(
        'Transaction conflict encountered. Please retry.',
        409,
        'TRANSACTION_CONFLICT'
      );
    case '55P03':
    case '57014':
      return new AppError(
        'Database operation timed out. Please retry shortly.',
        503,
        'DATABASE_TIMEOUT'
      );
    default:
      break;
  }

  return new AppError(
    'An unexpected database error occurred.',
    500,
    'DATABASE_ERROR',
    isDev ? { message: error?.message } : null
  );
};

export { isPrismaOrPgError };

export default {
  handleDatabaseError,
  isPrismaOrPgError,
};
