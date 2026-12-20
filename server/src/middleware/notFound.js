import AppError from '../utils/AppError.js';

export const notFoundMiddleware = (req, res, next) => {
  next(
    new AppError(
      `Endpoint ${req.method} ${req.originalUrl} not found on this server`,
      404,
      'NOT_FOUND'
    )
  );
};

export default notFoundMiddleware;
