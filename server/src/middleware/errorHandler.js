import logger from '../config/logger.js';
import env from '../config/env.js';
import { handleDatabaseError, isPrismaOrPgError } from '../utils/database-errors.js';

const maskIp = ip => {
  if (!ip || typeof ip !== 'string') return null;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
  }
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return `${parts.slice(0, 3).join(':')}:...:xxxx`;
  }
  return '[REDACTED_IP]';
};

export const errorHandlerMiddleware = (err, req, res, _next) => {
  let normalizedErr = err;

  if (err?.type === 'entity.parse.failed' && err instanceof SyntaxError) {
    normalizedErr = {
      isOperational: true,
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
    };
  } else if (err?.type === 'entity.too.large') {
    normalizedErr = {
      isOperational: true,
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds the maximum allowed size.',
    };
  } else if (err?.code === 'LIMIT_FILE_SIZE') {
    normalizedErr = {
      isOperational: true,
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: 'Uploaded file exceeds the maximum allowed size.',
    };
  } else if (!err?.isOperational && isPrismaOrPgError(err)) {
    normalizedErr = handleDatabaseError(err);
  }

  const isOperational = normalizedErr?.isOperational || false;
  let statusCode =
    normalizedErr?.statusCode ||
    (normalizedErr?.status && typeof normalizedErr.status === 'number'
      ? normalizedErr.status
      : 500);
  let errorCode = normalizedErr?.code || 'INTERNAL_SERVER_ERROR';
  let message = normalizedErr?.message || 'An unexpected error occurred';
  let details = normalizedErr?.details || null;

  // Log error with appropriate severity
  if (statusCode >= 500) {
    logger.error(
      {
        err: {
          name: err?.name,
          message: err?.message,
          stack: err?.stack,
          code: err?.code,
        },
        req: {
          method: req.method,
          url: req.originalUrl,
          ip: maskIp(req.ip),
        },
      },
      'Server error handled'
    );
  } else {
    logger.warn(
      {
        statusCode,
        code: errorCode,
        message,
        method: req.method,
        url: req.originalUrl,
      },
      'Client error handled'
    );
  }

  // Sanitize ALL non-operational errors in production regardless of statusCode
  if (env.NODE_ENV === 'production' && !isOperational) {
    if (statusCode >= 500) {
      message = 'An unexpected error occurred. Please try again later.';
      errorCode = 'INTERNAL_SERVER_ERROR';
    } else {
      message = 'Request could not be processed.';
      errorCode = 'BAD_REQUEST';
    }
    details = null;
  }

  const responsePayload = {
    success: false,
    error: {
      code: errorCode,
      message,
      ...(details ? { details } : {}),
      ...(env.NODE_ENV === 'development' && err?.stack ? { stack: err.stack } : {}),
    },
  };

  return res.status(statusCode).json(responsePayload);
};

export default errorHandlerMiddleware;
