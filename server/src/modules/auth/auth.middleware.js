import env from '../../config/env.js';
import tokenService from './token.service.js';
import AppError from '../../utils/AppError.js';
import { getPrismaClient } from '../../database/prisma.js';

const parseAllowedOrigins = originString => {
  if (!originString) return ['http://localhost:5173'];
  return originString
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
};

const allowedOrigins = parseAllowedOrigins(env.CLIENT_ORIGIN);

/**
 * Middleware that verifies that incoming browser requests originate from an allowed origin.
 */
export const validateOrigin = (req, _res, next) => {
  const origin = req.headers.origin;

  // Non-browser or same-origin requests without origin header
  if (!origin) {
    return next();
  }

  if (allowedOrigins.includes(origin)) {
    return next();
  }

  // Allow localhost during non-production development
  if (env.NODE_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin)) {
    return next();
  }

  return next(
    AppError.forbidden(`Origin ${origin} is not permitted.`, 'FORBIDDEN_ORIGIN')
  );
};

/**
 * Middleware that mandates the presence of a custom CSRF protection header on cookie-authenticated requests.
 */
export const requireCsrfHeader = (req, _res, next) => {
  const clientHeader = req.headers['x-taskflow-client'];

  if (!clientHeader || clientHeader !== 'web') {
    return next(
      AppError.badRequest(
        'Request is missing required custom CSRF protection header.',
        'MISSING_REQUIRED_HEADER'
      )
    );
  }

  next();
};

/**
 * Middleware that extracts and verifies the short-lived JWT access token from the Authorization header.
 * Attaches minimal stateless identity claims (id = sub, sessionId = sid) to req.user.
 */
export const authenticateToken = (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return next(
      AppError.unauthorized('Authorization header is required.', 'UNAUTHORIZED')
    );
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return next(
      AppError.unauthorized(
        'Authorization header must use Bearer scheme.',
        'INVALID_TOKEN'
      )
    );
  }

  const token = parts[1];

  try {
    const payload = tokenService.verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      sessionId: payload.sid,
    };
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Stateful security gate that validates the active session, session family,
 * and user account status against PostgreSQL.
 *
 * Must be preceded by authenticateToken to establish req.user identity.
 */
export const requireActiveSession = async (req, _res, next) => {
  if (!req.user?.id || !req.user?.sessionId) {
    return next(
      AppError.unauthorized('Authentication context is missing.', 'UNAUTHORIZED')
    );
  }

  const prisma = getPrismaClient();

  try {
    const session = await prisma.session.findUnique({
      where: { id: req.user.sessionId },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        family: {
          select: {
            id: true,
            userId: true,
            revokedAt: true,
            expiresAt: true,
          },
        },
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
            isActive: true,
            createdAt: true,
          },
        },
      },
    });

    if (!session) {
      return next(
        AppError.unauthorized(
          'Session has been revoked or does not exist.',
          'INVALID_SESSION'
        )
      );
    }

    if (session.userId !== req.user.id) {
      return next(
        AppError.unauthorized(
          'Session does not belong to authenticated user.',
          'INVALID_SESSION'
        )
      );
    }

    if (session.revokedAt !== null) {
      return next(AppError.unauthorized('Session has been revoked.', 'SESSION_REVOKED'));
    }

    const now = new Date();

    if (new Date(session.expiresAt) <= now) {
      return next(
        AppError.unauthorized(
          'Session has expired. Please log in again.',
          'SESSION_EXPIRED'
        )
      );
    }

    if (!session.family || session.family.userId !== req.user.id) {
      return next(
        AppError.unauthorized(
          'Session family is invalid or mismatched.',
          'INVALID_SESSION'
        )
      );
    }

    if (session.family.revokedAt !== null) {
      return next(
        AppError.unauthorized(
          'Session family has been revoked.',
          'SESSION_FAMILY_REVOKED'
        )
      );
    }

    if (new Date(session.family.expiresAt) <= now) {
      return next(
        AppError.unauthorized(
          'Session family has expired. Please log in again.',
          'SESSION_EXPIRED'
        )
      );
    }

    if (!session.user || !session.user.isActive) {
      return next(
        AppError.forbidden(
          'Account has been deactivated. Please contact support.',
          'ACCOUNT_DEACTIVATED'
        )
      );
    }

    // Attach validated stateful context to request
    req.session = session;
    req.sessionFamily = session.family;
    req.user = {
      ...req.user,
      ...session.user,
    };

    next();
  } catch (err) {
    next(err);
  }
};

export default {
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
};
