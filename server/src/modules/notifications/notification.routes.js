import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import notificationService from './notification.service.js';
import { requireCsrfHeader } from '../auth/auth.middleware.js';
import { validateParams, validateQuery } from '../tasks/task.validation.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const notificationRouter = Router({ mergeParams: true });

const notificationParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  notificationId: z.string().uuid({ message: 'Invalid notification ID format' }),
});

const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform(v => v === 'true'),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

const notificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many notification requests. Please try again shortly.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// GET /api/v1/workspaces/:workspaceId/notifications
notificationRouter.get(
  '/',
  notificationLimiter,
  validateQuery(listNotificationsQuerySchema),
  async (req, res, next) => {
    try {
      const { workspaceId } = req.params;
      const { unreadOnly, limit } = req.validatedQuery || req.query;
      const data = await notificationService.listNotifications({
        userId: req.user.id,
        workspaceId,
        unreadOnly,
        limit,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/v1/workspaces/:workspaceId/notifications/:notificationId/read
notificationRouter.patch(
  '/:notificationId/read',
  requireCsrfHeader,
  notificationLimiter,
  validateParams(notificationParamsSchema),
  async (req, res, next) => {
    try {
      const { workspaceId, notificationId } = req.params;
      const data = await notificationService.markAsRead({
        userId: req.user.id,
        workspaceId,
        notificationId,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/v1/workspaces/:workspaceId/notifications/read-all
notificationRouter.post(
  '/read-all',
  requireCsrfHeader,
  notificationLimiter,
  async (req, res, next) => {
    try {
      const { workspaceId } = req.params;
      const data = await notificationService.markAllAsRead({
        userId: req.user.id,
        workspaceId,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default notificationRouter;
