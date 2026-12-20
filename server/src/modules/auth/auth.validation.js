import { z } from 'zod';
import AppError from '../../utils/AppError.js';
import { PASSWORD_LIMITS } from './password.service.js';

/**
 * Normalizes an email address with consistent trimming, Unicode NFKC normalization,
 * and standard lowercasing.
 *
 * @param {string} email
 * @returns {string}
 */
export const normalizeEmail = email => {
  if (typeof email !== 'string') {
    return '';
  }

  // Strip leading/trailing whitespace, apply Unicode NFKC compatibility composition, and lowercase
  return email.trim().normalize('NFKC').toLowerCase();
};

/**
 * Standard RFC 5322 compliant email regular expression for strict syntax validation.
 */
const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const registerSchema = z.object({
  displayName: z
    .string({ required_error: 'Display name is required' })
    .trim()
    .min(2, 'Display name must be at least 2 characters')
    .max(50, 'Display name cannot exceed 50 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .min(3, 'Email must be at least 3 characters')
    .max(255, 'Email cannot exceed 255 characters')
    .regex(EMAIL_REGEX, 'Please provide a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(
      PASSWORD_LIMITS.MIN_LENGTH,
      `Password must be at least ${PASSWORD_LIMITS.MIN_LENGTH} characters long`
    )
    .max(
      PASSWORD_LIMITS.MAX_LENGTH,
      `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters`
    ),
});

export const verifyCredentialsSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .min(3, 'Email must be at least 3 characters')
    .max(255, 'Email cannot exceed 255 characters')
    .regex(EMAIL_REGEX, 'Please provide a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required')
    .max(
      PASSWORD_LIMITS.MAX_LENGTH,
      `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters`
    ),
});

export const loginSchema = verifyCredentialsSchema;

export const forgotPasswordSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .min(3, 'Email must be at least 3 characters')
    .max(255, 'Email cannot exceed 255 characters')
    .regex(EMAIL_REGEX, 'Please provide a valid email address'),
});

export const resetPasswordSchema = z.object({
  token: z
    .string({ required_error: 'Reset token is required' })
    .trim()
    .regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid or malformed reset token'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(
      PASSWORD_LIMITS.MIN_LENGTH,
      `Password must be at least ${PASSWORD_LIMITS.MIN_LENGTH} characters long`
    )
    .max(
      PASSWORD_LIMITS.MAX_LENGTH,
      `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters`
    ),
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Current password is required' })
    .min(1, 'Current password is required')
    .max(
      PASSWORD_LIMITS.MAX_LENGTH,
      `Current password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters`
    ),
  newPassword: z
    .string({ required_error: 'New password is required' })
    .min(
      PASSWORD_LIMITS.MIN_LENGTH,
      `Password must be at least ${PASSWORD_LIMITS.MIN_LENGTH} characters long`
    )
    .max(
      PASSWORD_LIMITS.MAX_LENGTH,
      `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters`
    ),
});

/**
 * Express middleware helper that validates req.body against a Zod schema.
 * Throws a structured AppError on validation failure.
 *
 * @param {z.ZodSchema} schema
 */
export const validateBody = schema => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const fieldErrors = result.error.flatten().fieldErrors;
      const firstError = Object.values(fieldErrors).flat()[0] || 'Validation failed';

      return next(
        AppError.badRequest(firstError, 'VALIDATION_ERROR', {
          errors: fieldErrors,
        })
      );
    }

    req.body = result.data;
    next();
  };
};

export default {
  normalizeEmail,
  registerSchema,
  verifyCredentialsSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  validateBody,
};
