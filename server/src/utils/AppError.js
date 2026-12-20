/**
 * TaskFlow 2.0 — Standard Application Error
 * Encapsulates operational HTTP errors with explicit status codes and error codes.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.code = code;
    this.details = details;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad Request', code = 'BAD_REQUEST', details = null) {
    return new AppError(message, 400, code, details);
  }

  static notFound(message = 'Resource Not Found', code = 'NOT_FOUND', details = null) {
    return new AppError(message, 404, code, details);
  }

  static unauthorized(message = 'Unauthorized', code = 'UNAUTHORIZED', details = null) {
    return new AppError(message, 401, code, details);
  }

  static forbidden(message = 'Forbidden', code = 'FORBIDDEN', details = null) {
    return new AppError(message, 403, code, details);
  }

  static conflict(message = 'Conflict', code = 'CONFLICT', details = null) {
    return new AppError(message, 409, code, details);
  }

  static internal(
    message = 'Internal Server Error',
    code = 'INTERNAL_SERVER_ERROR',
    details = null
  ) {
    return new AppError(message, 500, code, details);
  }
}

export default AppError;
