import { z } from 'zod';

const passwordSchema = z.string().min(12, 'Use at least 12 characters').refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password cannot exceed 72 UTF-8 bytes');

export const registerValidator = {
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60, 'Name cannot exceed 60 characters'),
    email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
    password: passwordSchema,
    workspaceName: z.string().trim().max(100).optional(),
  }),
};

export const loginValidator = {
  body: z.object({
    email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
    password: z.string().min(1, 'Password is required').max(256),
  }),
};

export const updateProfileValidator = {
  body: z.object({
    name: z.string().trim().min(2).max(60).optional(),
    avatar: z.union([z.literal(''), z.string().url().max(2048).refine((value) => value.startsWith('https://'), 'Avatar URL must use HTTPS')]).optional(),
    jobTitle: z.string().trim().max(100).optional(),
    currentWorkspace: z.string().optional(),
  }),
};

export const changePasswordValidator = {
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
  }),
};

export const refreshTokenValidator = {
  body: z.object({
    refreshToken: z.string().optional(),
  }),
};

export default {
  registerValidator,
  loginValidator,
  updateProfileValidator,
  changePasswordValidator,
  refreshTokenValidator,
};
