import { z } from 'zod';
import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Task Input Validation Schemas
 * Enforces strict typing, length bounds, UUID verification, and enum constraints.
 */

export const createTaskSchema = z
  .object({
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title cannot be empty')
      .max(200, 'Title cannot exceed 200 characters')
      .refine(val => !val.includes('\0'), {
        message: 'Title cannot contain null bytes',
      }),
    description: z
      .string()
      .trim()
      .max(10000, 'Description cannot exceed 10000 characters')
      .refine(val => !val.includes('\0'), {
        message: 'Description cannot contain null bytes',
      })
      .nullable()
      .optional(),
    priority: z
      .enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], {
        errorMap: () => ({ message: 'Priority must be LOW, MEDIUM, HIGH, or URGENT' }),
      })
      .default('MEDIUM'),
    dueDate: z
      .union([
        z.string().datetime({
          offset: true,
          message: 'Due date must be a valid ISO-8601 timestamp',
        }),
        z.null(),
      ])
      .optional()
      .transform(val => (val ? new Date(val) : null)),
  })
  .strict();

export const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title cannot be empty')
      .max(200, 'Title cannot exceed 200 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(10000, 'Description cannot exceed 10000 characters')
      .nullable()
      .optional(),
    status: z
      .enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'], {
        errorMap: () => ({
          message: 'Status must be TODO, IN_PROGRESS, IN_REVIEW, DONE, or CANCELLED',
        }),
      })
      .optional(),
    priority: z
      .enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], {
        errorMap: () => ({ message: 'Priority must be LOW, MEDIUM, HIGH, or URGENT' }),
      })
      .optional(),
    dueDate: z
      .union([
        z.string().datetime({
          offset: true,
          message: 'Due date must be a valid ISO-8601 timestamp',
        }),
        z.null(),
      ])
      .optional()
      .transform(val => (val !== undefined ? (val ? new Date(val) : null) : undefined)),
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const listTasksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assigneeId: z.string().uuid({ message: 'Invalid assignee ID format' }).optional(),
  reporterId: z.string().uuid({ message: 'Invalid reporter ID format' }).optional(),
  search: z.string().trim().max(200).optional(),
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .transform(v => (v === 'true' ? true : v === 'false' ? false : undefined)),
  sortBy: z
    .enum(['createdAt', 'updatedAt', 'dueDate', 'taskNumber', 'position'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const taskProjectParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
});

export const taskParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
});

export const taskAssigneeParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
  userId: z.string().uuid({ message: 'Invalid user ID format' }),
});

export const taskSubtaskParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
  subtaskId: z.string().uuid({ message: 'Invalid subtask ID format' }),
});

export const taskCommentParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
  commentId: z.string().uuid({ message: 'Invalid comment ID format' }),
});

export const createSubtaskSchema = z
  .object({
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title cannot be empty')
      .max(200, 'Title cannot exceed 200 characters'),
  })
  .strict();

export const updateSubtaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title cannot be empty')
      .max(200, 'Title cannot exceed 200 characters')
      .optional(),
    isCompleted: z.boolean().optional(),
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const createCommentSchema = z
  .object({
    content: z
      .string({ required_error: 'Content is required' })
      .trim()
      .min(1, 'Comment cannot be empty')
      .max(5000, 'Comment cannot exceed 5000 characters')
      .refine(val => !val.includes('\0'), {
        message: 'Comment content cannot contain null bytes',
      }),
  })
  .strict();

export const updateCommentSchema = z
  .object({
    content: z
      .string({ required_error: 'Content is required' })
      .trim()
      .min(1, 'Comment cannot be empty')
      .max(5000, 'Comment cannot exceed 5000 characters')
      .refine(val => !val.includes('\0'), {
        message: 'Comment content cannot contain null bytes',
      }),
  })
  .strict();

export const listCommentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listActivitiesQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
});

export const reorderTaskSchema = z
  .object({
    targetStatus: z
      .enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'], {
        errorMap: () => ({
          message:
            'Target status must be TODO, IN_PROGRESS, IN_REVIEW, DONE, or CANCELLED',
        }),
      })
      .optional(),
    afterTaskId: z
      .string()
      .uuid({ message: 'afterTaskId must be a valid UUID' })
      .nullable()
      .optional(),
  })
  .strict()
  .refine(data => data.targetStatus !== undefined || data.afterTaskId !== undefined, {
    message: 'At least targetStatus or afterTaskId must be provided',
  });

export const assignUserSchema = z
  .object({
    userId: z.string().uuid({ message: 'User ID must be a valid UUID' }),
  })
  .strict();

/**
 * Request body validator middleware
 */
export const validateBody = schema => (req, _res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const errorDetails = result.error.errors.map(e => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return next(
      AppError.badRequest('Validation failed.', 'VALIDATION_ERROR', errorDetails)
    );
  }
  req.body = result.data;
  next();
};

/**
 * Route parameters validator middleware
 */
export const validateParams = schema => (req, _res, next) => {
  const result = schema.safeParse(req.params);
  if (!result.success) {
    const errorDetails = result.error.errors.map(e => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return next(
      AppError.badRequest('Invalid route parameters.', 'VALIDATION_ERROR', errorDetails)
    );
  }
  req.params = result.data;
  next();
};

/**
 * Query parameters validator middleware
 */
export const validateQuery = schema => (req, _res, next) => {
  const result = schema.safeParse(req.query);
  if (!result.success) {
    const errorDetails = result.error.errors.map(e => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return next(
      AppError.badRequest('Invalid query parameters.', 'VALIDATION_ERROR', errorDetails)
    );
  }
  req.validatedQuery = result.data;
  next();
};

export default {
  createTaskSchema,
  updateTaskSchema,
  listTasksQuerySchema,
  taskProjectParamsSchema,
  taskParamsSchema,
  taskAssigneeParamsSchema,
  taskSubtaskParamsSchema,
  taskCommentParamsSchema,
  createSubtaskSchema,
  updateSubtaskSchema,
  createCommentSchema,
  updateCommentSchema,
  listCommentsQuerySchema,
  listActivitiesQuerySchema,
  reorderTaskSchema,
  assignUserSchema,
  validateBody,
  validateParams,
  validateQuery,
};
