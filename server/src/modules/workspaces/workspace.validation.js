import { z } from 'zod';
import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Workspace Validation Schemas
 * Enforces strict input filtering and rejects unauthorized or unexpected fields.
 */

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createWorkspaceSchema = z
  .object({
    name: z
      .string({ required_error: 'Workspace name is required' })
      .trim()
      .min(1, 'Workspace name must be at least 1 character')
      .max(64, 'Workspace name cannot exceed 64 characters'),
    slug: z
      .string({ required_error: 'Workspace slug is required' })
      .trim()
      .min(3, 'Workspace slug must be at least 3 characters')
      .max(48, 'Workspace slug cannot exceed 48 characters')
      .regex(
        SLUG_REGEX,
        'Workspace slug must contain only lowercase alphanumeric characters and single hyphens, and cannot start or end with a hyphen'
      ),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const updateWorkspaceSchema = z
  .object({
    name: z
      .string({ required_error: 'Workspace name is required' })
      .trim()
      .min(1, 'Workspace name must be at least 1 character')
      .max(64, 'Workspace name cannot exceed 64 characters'),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const inviteMemberSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address format'),
    role: z.enum(['ADMIN', 'MEMBER', 'VIEWER'], {
      required_error: 'Role is required',
      invalid_type_error: 'Role must be ADMIN, MEMBER, or VIEWER',
    }),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const invitationTokenSchema = z
  .object({
    token: z
      .string({ required_error: 'Invitation token is required' })
      .trim()
      .min(32, 'Invitation token is invalid')
      .max(128, 'Invitation token is invalid'),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(['ADMIN', 'MEMBER', 'VIEWER'], {
      required_error: 'Role is required',
      invalid_type_error: 'Role must be ADMIN, MEMBER, or VIEWER',
    }),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const transferOwnershipSchema = z
  .object({
    targetUserId: z
      .string({ required_error: 'Target user ID is required' })
      .uuid('Invalid target user ID format'),
    demoteToRole: z
      .enum(['ADMIN', 'MEMBER', 'VIEWER'], {
        invalid_type_error: 'Demote role must be ADMIN, MEMBER, or VIEWER',
      })
      .default('ADMIN'),
  })
  .strict({ message: 'Request contains unrecognized fields' });

export const workspaceParamsSchema = z
  .object({
    workspaceId: z
      .string({ required_error: 'Workspace ID is required' })
      .uuid('Invalid workspace ID format'),
  })
  .strict();

export const invitationParamsSchema = z
  .object({
    workspaceId: z
      .string({ required_error: 'Workspace ID is required' })
      .uuid('Invalid workspace ID format'),
    invitationId: z
      .string({ required_error: 'Invitation ID is required' })
      .uuid('Invalid invitation ID format'),
  })
  .strict();

export const memberParamsSchema = z
  .object({
    workspaceId: z
      .string({ required_error: 'Workspace ID is required' })
      .uuid('Invalid workspace ID format'),
    userId: z
      .string({ required_error: 'User ID is required' })
      .uuid('Invalid user ID format'),
  })
  .strict();

/**
 * Express middleware helper that validates req.body against a Zod schema.
 * Replaces req.body with parsed sanitized data.
 *
 * @param {z.ZodSchema} schema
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
 * Replaces req.params with parsed sanitized data.
 *
 * @param {z.ZodSchema} schema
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

    req.params = result.data;
    next();
  };
};

export default {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  inviteMemberSchema,
  invitationTokenSchema,
  updateMemberRoleSchema,
  transferOwnershipSchema,
  workspaceParamsSchema,
  invitationParamsSchema,
  memberParamsSchema,
  validateBody,
  validateParams,
};
