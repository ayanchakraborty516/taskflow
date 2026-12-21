import crypto from 'crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  register,
  login,
  refresh,
  syncSession,
  logout,
  logoutAll,
  getMe,
  forgotPassword,
  resetPassword,
  changePassword,
} from './auth.controller.js';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  normalizeEmail,
  validateBody,
} from './auth.validation.js';
import {
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
} from './auth.middleware.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const authRouter = Router();

/**
 * Registration Rate Limiter:
 * Restricts registration attempts to 5 per 15-minute window per IP.
 * Defends against automated bot registrations and Argon2 resource exhaustion.
 */
export const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many registration attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Credential Verification Rate Limiter:
 * Restricts failed login attempts to 5 per 15-minute window per IP.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many login attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Refresh Token Rate Limiter:
 * Restricts refresh attempts to 30 per 15-minute window per IP.
 */
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many refresh attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Logout Rate Limiter:
 * Restricts logout attempts to 30 per 15-minute window per IP.
 */
export const logoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many logout attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Logout-All Rate Limiter:
 * Restricts logout-all attempts to 10 per 15-minute window per IP.
 */
export const logoutAllLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many logout-all attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Forgot-Password Rate Limiter (IP-based):
 * Restricts forgot-password attempts to 5 per 15-minute window per IP.
 */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many password reset requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Forgot-Password Account Rate Limiter:
 * Restricts forgot-password attempts to 3 per 15-minute window per account.
 * Key uses a HMAC-SHA-256 hash of normalized email keyed by RATE_LIMIT_SECRET
 * to preserve privacy without storing plaintext email keys or exposing to precomputed rainbow attacks.
 */
export const forgotPasswordAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => {
    const rawEmail =
      typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (!rawEmail) {
      return req.ip || 'unknown-ip';
    }
    const emailHmac = crypto
      .createHmac('sha256', env.RATE_LIMIT_SECRET)
      .update(rawEmail)
      .digest('hex');
    return `rl:forgot-pw:${emailHmac}`;
  },
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many password reset requests for this account. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Reset-Password Rate Limiter:
 * Restricts reset-password attempts to 5 per 15-minute window per IP.
 */
export const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many password reset attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Change-Password Rate Limiter:
 * Restricts password change attempts to 10 per 15-minute window per authenticated user.
 */
export const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => {
    return req.user?.id || req.ip || 'unknown-user';
  },
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many password change attempts. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

export const meLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-user',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many requests. Please try again shortly.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// POST /api/v1/auth/register
authRouter.post(
  '/register',
  validateOrigin,
  registrationLimiter,
  validateBody(registerSchema),
  register
);

// POST /api/v1/auth/login
authRouter.post('/login', validateOrigin, loginLimiter, validateBody(loginSchema), login);

// POST /api/v1/auth/refresh
authRouter.post('/refresh', validateOrigin, requireCsrfHeader, refreshLimiter, refresh);

authRouter.post(
  '/sync',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  meLimiter,
  syncSession
);

// POST /api/v1/auth/logout
authRouter.post('/logout', validateOrigin, requireCsrfHeader, logoutLimiter, logout);

// POST /api/v1/auth/logout-all
authRouter.post(
  '/logout-all',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  logoutAllLimiter,
  logoutAll
);

// GET /api/v1/auth/me
authRouter.get('/me', authenticateToken, requireActiveSession, meLimiter, getMe);

// POST /api/v1/auth/forgot-password
authRouter.post(
  '/forgot-password',
  validateOrigin,
  forgotPasswordLimiter,
  validateBody(forgotPasswordSchema),
  forgotPasswordAccountLimiter,
  forgotPassword
);

// POST /api/v1/auth/reset-password
authRouter.post(
  '/reset-password',
  validateOrigin,
  resetPasswordLimiter,
  validateBody(resetPasswordSchema),
  resetPassword
);

// POST /api/v1/auth/change-password
authRouter.post(
  '/change-password',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  changePasswordLimiter,
  validateBody(changePasswordSchema),
  changePassword
);

export default authRouter;
