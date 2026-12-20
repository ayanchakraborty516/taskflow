import { z } from 'zod';
import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Project Validation Schemas
 * Enforces strict input validation and rejects unauthorized or mass-assigned fields.
 */

const KEY_REGEX = /^[A-Z0-9]+$/;

export const createProjectSchema = z
  .object({
    name: z
      .string({ required_error: 'Project name is required' })
      .trim()
      .min(1, 'Project name must be at least 1 character')
      .max(100, 'Project name cannot exceed 100 characters'),
    key: z
      .string({ required_error: 'Project key is required' })
      .trim()
      .min(2, 'Project key must be at least 2 characters')
      .max(10, 'Project key cannot exceed 10 characters')
      .regex(KEY_REGEX, 'Project key must contain only uppercase letters and digits'),
    description: z
      .string()
      .trim()
      .max(1000, 'Description cannot exceed 1000 characters')
      .optional()
      .nullable(),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const updateProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Project name must be at least 1 character')
      .max(100, 'Project name cannot exceed 100 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description cannot exceed 1000 characters')
      .optional()
      .nullable(),
  })
  .strict({ message: 'Request contains unrecognized fields' })
  .refine(data => data.name !== undefined || data.description !== undefined, {
    message: 'At least one field (name or description) must be provided for update',
  });

export const listProjectsQuerySchema = z
  .object({
    status: z.enum(['ACTIVE', 'ARCHIVED', 'COMPLETED']).optional(),
    page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1, 'Limit must be at least 1')
      .max(100, 'Limit cannot exceed 100')
      .default(20),
  })
  .strict({ message: 'Query contains unrecognized parameters' });

export const workspaceParamsSchema = z
  .object({
    workspaceId: z.string().uuid('Invalid workspace ID format'),
  })
  .passthrough();

export const projectParamsSchema = z
  .object({
    workspaceId: z.string().uuid('Invalid workspace ID format'),
    projectId: z.string().uuid('Invalid project ID format'),
  })
  .passthrough();

export const projectMemberParamsSchema = z
  .object({
    workspaceId: z.string().uuid('Invalid workspace ID format'),
    projectId: z.string().uuid('Invalid project ID format'),
    userId: z.string().uuid('Invalid user ID format'),
  })
  .passthrough();

export const addProjectMemberSchema = z
  .object({
    userId: z
      .string({ required_error: 'User ID is required' })
      .uuid('Invalid user ID format'),
    role: z
      .enum(['LEAD', 'CONTRIBUTOR', 'VIEWER'], {
        invalid_type_error: 'Role must be LEAD, CONTRIBUTOR, or VIEWER',
      })
      .default('CONTRIBUTOR'),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const updateProjectMemberRoleSchema = z
  .object({
    role: z.enum(['LEAD', 'CONTRIBUTOR', 'VIEWER'], {
      required_error: 'Role is required',
      invalid_type_error: 'Role must be LEAD, CONTRIBUTOR, or VIEWER',
    }),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const updateProjectStatusSchema = z
  .object({
    status: z.enum(['ACTIVE', 'ARCHIVED', 'COMPLETED'], {
      required_error: 'Status is required',
      invalid_type_error: 'Status must be ACTIVE, ARCHIVED, or COMPLETED',
    }),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const listProjectMembersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1, 'Limit must be at least 1')
      .max(100, 'Limit cannot exceed 100')
      .default(50),
  })
  .strict({ message: 'Query contains unrecognized parameters' });

/**
 * Express middleware helper that validates req.body against a Zod schema.
 */
export const validateBody = schema => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const fieldErrors = result.error.flatten().fieldErrors;
      const formErrors = result.error.flatten().formErrors;
      const firstError =
        Object.values(fieldErrors).flat()[0] || formErrors[0] || 'Validation failed';

      return next(
        AppError.badRequest(firstError, 'VALIDATION_ERROR', {
          errors: fieldErrors,
          formErrors,
        })
      );
    }

    req.body = result.data;
    next();
  };
};

/**
 * Express middleware helper that validates req.params against a Zod schema.
 */
export const validateParams = schema => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);

    if (!result.success) {
      const fieldErrors = result.error.flatten().fieldErrors;
      const formErrors = result.error.flatten().formErrors;
      const firstError =
        Object.values(fieldErrors).flat()[0] || formErrors[0] || 'Invalid parameter';

      return next(
        AppError.badRequest(firstError, 'VALIDATION_ERROR', {
          errors: fieldErrors,
          formErrors,
        })
      );
    }

    req.params = { ...req.params, ...result.data };
    next();
  };
};

/**
 * Express middleware helper that validates req.query against a Zod schema.
 * Stores sanitized query parameters on req.validatedQuery (Express 5 compatibility).
 */
export const validateQuery = schema => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);

    if (!result.success) {
      const fieldErrors = result.error.flatten().fieldErrors;
      const formErrors = result.error.flatten().formErrors;
      const firstError =
        Object.values(fieldErrors).flat()[0] ||
        formErrors[0] ||
        'Invalid query parameter';

      return next(
        AppError.badRequest(firstError, 'VALIDATION_ERROR', {
          errors: fieldErrors,
          formErrors,
        })
      );
    }

    req.validatedQuery = result.data;
    next();
  };
};

export default {
  createProjectSchema,
  updateProjectSchema,
  listProjectsQuerySchema,
  workspaceParamsSchema,
  projectParamsSchema,
  projectMemberParamsSchema,
  addProjectMemberSchema,
  updateProjectMemberRoleSchema,
  updateProjectStatusSchema,
  listProjectMembersQuerySchema,
  validateBody,
  validateParams,
  validateQuery,
};
