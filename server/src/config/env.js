import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from server root or repo root
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const DEFAULT_DEV_JWT_SECRET =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
export const DEFAULT_DEV_JWT_KEY_ID = 'tf-2026-v1';
export const DEFAULT_DEV_RATE_LIMIT_SECRET =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
export const DEFAULT_DEV_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/taskflow_v2_dev?schema=public';

export const parseTrustProxy = val => {
  if (
    val === false ||
    val === 'false' ||
    val === '0' ||
    val === undefined ||
    val === null
  ) {
    return false;
  }
  if (val === true || val === 'true') {
    return true;
  }
  if (typeof val === 'number') {
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) {
      return parseInt(trimmed, 10);
    }
    return trimmed;
  }
  return false;
};

export const checkEntropy = (secret, fieldName = 'JWT_ACCESS_SECRET') => {
  try {
    if (typeof secret !== 'string') {
      return {
        valid: false,
        message: `${fieldName} must be a string`,
      };
    }

    // Check for hex string
    if (/^[0-9a-fA-F]+$/.test(secret)) {
      if (secret.length % 2 !== 0) {
        return {
          valid: false,
          message: `Hex-encoded ${fieldName} must have an even number of characters`,
        };
      }
      const byteLen = Buffer.from(secret, 'hex').length;
      if (byteLen < 32) {
        return {
          valid: false,
          message: `${fieldName} must contain at least 32 bytes (256 bits) of decoded cryptographic entropy (e.g. 64 hex characters)`,
        };
      }
      if (new Set(secret.toLowerCase()).size < 4) {
        return {
          valid: false,
          message: `${fieldName} has insufficient character diversity`,
        };
      }
      return { valid: true };
    }

    // Check for base64 string
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(secret) && secret.length >= 44) {
      const byteLen = Buffer.from(secret, 'base64').length;
      if (byteLen >= 32 && new Set(secret).size >= 4) {
        return { valid: true };
      }
    }

    // Check for UTF-8 fallback
    const byteLen = Buffer.from(secret, 'utf-8').length;
    if (byteLen >= 32 && new Set(secret).size >= 4) {
      return { valid: true };
    }

    return {
      valid: false,
      message: `${fieldName} must contain at least 32 bytes (256 bits) of cryptographic entropy`,
    };
  } catch {
    return {
      valid: false,
      message: `Invalid ${fieldName} encoding or format`,
    };
  }
};

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    DATABASE_URL: z.string().optional(),
    DIRECT_DATABASE_URL: z.string().optional(),
    TEST_DATABASE_URL: z.string().optional(),
    PGSSL: z.enum(['true', 'false']).optional(),
    CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
    APP_BASE_URL: z.string().optional(),
    LOG_LEVEL: z
      .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
      .default('info'),
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_KEY_ID: z.string().optional(),
    JWT_PREVIOUS_KEY_ID: z.string().optional(),
    JWT_PREVIOUS_SECRET: z.string().optional(),
    RATE_LIMIT_SECRET: z.string().optional(),
    COOKIE_TOPOLOGY: z.enum(['local', 'same-site', 'cross-site']).optional(),
    TRUST_PROXY: z.string().default('false'),
    EMAIL_PROVIDER: z.enum(['mock', 'resend']).optional(),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    STORAGE_PROVIDER: z.enum(['local', 's3']).optional(),
    UPLOAD_DIR: z.string().optional(),
    MAX_ATTACHMENT_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .max(25 * 1024 * 1024)
      .default(5 * 1024 * 1024),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_ENDPOINT: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === 'production';

    if (isProd) {
      if (!data.DATABASE_URL || data.DATABASE_URL.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production',
        });
      }

      if (!data.COOKIE_TOPOLOGY || data.COOKIE_TOPOLOGY === 'local') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_TOPOLOGY'],
          message:
            'COOKIE_TOPOLOGY must be explicitly set to "same-site" or "cross-site" in production',
        });
      }

      const origins = (data.CLIENT_ORIGIN || '')
        .split(',')
        .map(o => o.trim())
        .filter(Boolean);
      if (origins.length === 0 || origins.some(o => !o.startsWith('https://'))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CLIENT_ORIGIN'],
          message:
            'CLIENT_ORIGIN must contain one or more https:// origins in production',
        });
      }

      if (data.APP_BASE_URL && !data.APP_BASE_URL.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['APP_BASE_URL'],
          message: 'APP_BASE_URL must use https:// in production',
        });
      }

      if (!data.JWT_ACCESS_SECRET || data.JWT_ACCESS_SECRET.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET is required in production',
        });
      } else if (data.JWT_ACCESS_SECRET === DEFAULT_DEV_JWT_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Default development JWT_ACCESS_SECRET is not permitted in production',
        });
      } else {
        const entropy = checkEntropy(data.JWT_ACCESS_SECRET, 'JWT_ACCESS_SECRET');
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['JWT_ACCESS_SECRET'],
            message: entropy.message,
          });
        }
      }

      if (!data.JWT_KEY_ID || data.JWT_KEY_ID.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_KEY_ID'],
          message: 'JWT_KEY_ID is required in production',
        });
      }

      if (!data.RATE_LIMIT_SECRET || data.RATE_LIMIT_SECRET.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RATE_LIMIT_SECRET'],
          message: 'RATE_LIMIT_SECRET is required in production',
        });
      } else if (data.RATE_LIMIT_SECRET === DEFAULT_DEV_RATE_LIMIT_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RATE_LIMIT_SECRET'],
          message: 'Default development RATE_LIMIT_SECRET is not permitted in production',
        });
      } else {
        const entropy = checkEntropy(data.RATE_LIMIT_SECRET, 'RATE_LIMIT_SECRET');
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['RATE_LIMIT_SECRET'],
            message: entropy.message,
          });
        }
      }

      if (
        data.DIRECT_DATABASE_URL &&
        data.DIRECT_DATABASE_URL.trim() !== '' &&
        !/^postgres(ql)?:\/\//.test(data.DIRECT_DATABASE_URL.trim())
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DIRECT_DATABASE_URL'],
          message: 'DIRECT_DATABASE_URL must be a valid PostgreSQL connection URL',
        });
      }

      if (data.EMAIL_PROVIDER === 'mock') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EMAIL_PROVIDER'],
          message: 'EMAIL_PROVIDER=mock is not permitted in production',
        });
      } else if (!data.EMAIL_PROVIDER) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EMAIL_PROVIDER'],
          message: 'EMAIL_PROVIDER must be explicitly set to "resend" in production',
        });
      } else if (
        data.EMAIL_PROVIDER === 'resend' &&
        (!data.RESEND_API_KEY?.trim() || !data.EMAIL_FROM?.trim())
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RESEND_API_KEY'],
          message:
            'RESEND_API_KEY and EMAIL_FROM are required when EMAIL_PROVIDER=resend',
        });
      }

      if (data.STORAGE_PROVIDER === 's3') {
        const requiredS3 = [
          'S3_BUCKET',
          'S3_ENDPOINT',
          'S3_ACCESS_KEY_ID',
          'S3_SECRET_ACCESS_KEY',
        ];
        for (const key of requiredS3) {
          if (!data[key] || data[key].trim() === '') {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [key],
              message: `${key} is required when STORAGE_PROVIDER=s3 in production`,
            });
          }
        }
        if (
          data.S3_ENDPOINT &&
          data.S3_ENDPOINT.trim() !== '' &&
          !data.S3_ENDPOINT.trim().startsWith('https://')
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['S3_ENDPOINT'],
            message: 'S3_ENDPOINT must use https:// in production',
          });
        }
      }
    } else {
      if (data.JWT_ACCESS_SECRET) {
        const entropy = checkEntropy(data.JWT_ACCESS_SECRET, 'JWT_ACCESS_SECRET');
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['JWT_ACCESS_SECRET'],
            message: entropy.message,
          });
        }
      }

      if (data.RATE_LIMIT_SECRET) {
        const entropy = checkEntropy(data.RATE_LIMIT_SECRET, 'RATE_LIMIT_SECRET');
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['RATE_LIMIT_SECRET'],
            message: entropy.message,
          });
        }
      }
    }

    if (
      (data.JWT_PREVIOUS_KEY_ID && !data.JWT_PREVIOUS_SECRET) ||
      (!data.JWT_PREVIOUS_KEY_ID && data.JWT_PREVIOUS_SECRET)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_PREVIOUS_KEY_ID'],
        message: 'JWT_PREVIOUS_KEY_ID and JWT_PREVIOUS_SECRET must be set together',
      });
    } else if (data.JWT_PREVIOUS_SECRET) {
      const entropy = checkEntropy(data.JWT_PREVIOUS_SECRET, 'JWT_PREVIOUS_SECRET');
      if (!entropy.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_PREVIOUS_SECRET'],
          message: entropy.message,
        });
      }
    }
  })
  .transform(data => {
    const isProd = data.NODE_ENV === 'production';
    return {
      ...data,
      DATABASE_URL: data.DATABASE_URL || (isProd ? '' : DEFAULT_DEV_DATABASE_URL),
      COOKIE_TOPOLOGY: data.COOKIE_TOPOLOGY || (isProd ? 'same-site' : 'local'),
      JWT_ACCESS_SECRET: data.JWT_ACCESS_SECRET || DEFAULT_DEV_JWT_SECRET,
      JWT_KEY_ID: data.JWT_KEY_ID || DEFAULT_DEV_JWT_KEY_ID,
      RATE_LIMIT_SECRET: data.RATE_LIMIT_SECRET || DEFAULT_DEV_RATE_LIMIT_SECRET,
      EMAIL_PROVIDER:
        data.EMAIL_PROVIDER ||
        (isProd
          ? data.RESEND_API_KEY && data.EMAIL_FROM
            ? 'resend'
            : undefined
          : 'mock'),
      STORAGE_PROVIDER: data.STORAGE_PROVIDER || 'local',
    };
  });

export const validateEnv = (rawConfig = process.env) => {
  const result = envSchema.safeParse(rawConfig);

  if (!result.success) {
    const formattedErrors = result.error.flatten().fieldErrors;
    const errorDetails = Object.entries(formattedErrors)
      .map(([key, messages]) => `${key}: ${messages?.join(', ')}`)
      .join('; ');

    const err = new Error(`Environment configuration validation failed: ${errorDetails}`);
    err.name = 'EnvironmentValidationError';
    err.details = formattedErrors;
    throw err;
  }

  return result.data;
};

export const env = validateEnv(process.env);
export default env;
