import logger from '../config/logger.js';
import env from '../config/env.js';

export const errorHandlerMiddleware = (err, req, res, _next) => {
  const isOperational = err.isOperational || false;
  let statusCode =
    err.statusCode || (err.status && typeof err.status === 'number' ? err.status : 500);
  let errorCode = err.code || 'INTERNAL_SERVER_ERROR';
  let message = err.message || 'An unexpected error occurred';
  let details = err.details || null;

  // Log error with appropriate severity
  if (statusCode >= 500) {
    logger.error(
      {
        err: {
          name: err.name,
          message: err.message,
          stack: err.stack,
          code: err.code,
        },
        req: {
          method: req.method,
          url: req.originalUrl,
          ip: req.ip,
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

  // Sanitize 500 / unexpected errors in production to prevent leaking internal details
  if (env.NODE_ENV === 'production' && !isOperational && statusCode === 500) {
    message = 'An unexpected error occurred. Please try again later.';
    errorCode = 'INTERNAL_SERVER_ERROR';
    details = null;
  }

  const responsePayload = {
    success: false,
    error: {
      code: errorCode,
      message,
      ...(details ? { details } : {}),
      ...(env.NODE_ENV === 'development' && err.stack ? { stack: err.stack } : {}),
    },
  };

  return res.status(statusCode).json(responsePayload);
};

export default errorHandlerMiddleware;
