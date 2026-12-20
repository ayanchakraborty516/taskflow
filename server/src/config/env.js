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
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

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

export const checkEntropy = secret => {
  try {
    if (typeof secret !== 'string') {
      return {
        valid: false,
        message: 'JWT_ACCESS_SECRET must be a string',
      };
    }

    // Check for hex string
    if (/^[0-9a-fA-F]+$/.test(secret)) {
      if (secret.length % 2 !== 0) {
        return {
          valid: false,
          message: 'Hex-encoded JWT_ACCESS_SECRET must have an even number of characters',
        };
      }
      const byteLen = Buffer.from(secret, 'hex').length;
      if (byteLen < 32) {
        return {
          valid: false,
          message:
            'JWT_ACCESS_SECRET must contain at least 32 bytes (256 bits) of decoded cryptographic entropy (e.g. 64 hex characters)',
        };
      }
      return { valid: true };
    }

    // Check for base64 string
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(secret) && secret.length >= 44) {
      const byteLen = Buffer.from(secret, 'base64').length;
      if (byteLen >= 32) {
        return { valid: true };
      }
    }

    // Check for UTF-8 fallback
    const byteLen = Buffer.from(secret, 'utf-8').length;
    if (byteLen >= 32) {
      return { valid: true };
    }

    return {
      valid: false,
      message:
        'JWT_ACCESS_SECRET must contain at least 32 bytes (256 bits) of cryptographic entropy',
    };
  } catch {
    return {
      valid: false,
      message: 'Invalid JWT_ACCESS_SECRET encoding or format',
    };
  }
};

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .default(
        'postgresql://postgres:postgres@localhost:5432/taskflow_v2_dev?schema=public'
      ),
    TEST_DATABASE_URL: z.string().optional(),
    CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z
      .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
      .default('info'),
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_KEY_ID: z.string().optional(),
    RATE_LIMIT_SECRET: z.string().optional(),
    COOKIE_TOPOLOGY: z.enum(['local', 'same-site', 'cross-site']).default('local'),
    TRUST_PROXY: z.string().default('false'),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === 'production';

    if (isProd) {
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
        const entropy = checkEntropy(data.JWT_ACCESS_SECRET);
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
        const entropy = checkEntropy(data.RATE_LIMIT_SECRET);
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['RATE_LIMIT_SECRET'],
            message: entropy.message,
          });
        }
      }
    } else {
      // In non-production (development, test)
      if (data.JWT_ACCESS_SECRET) {
        const entropy = checkEntropy(data.JWT_ACCESS_SECRET);
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['JWT_ACCESS_SECRET'],
            message: entropy.message,
          });
        }
      }

      if (data.RATE_LIMIT_SECRET) {
        const entropy = checkEntropy(data.RATE_LIMIT_SECRET);
        if (!entropy.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['RATE_LIMIT_SECRET'],
            message: entropy.message,
          });
        }
      }
    }
  })
  .transform(data => {
    return {
      ...data,
      JWT_ACCESS_SECRET: data.JWT_ACCESS_SECRET || DEFAULT_DEV_JWT_SECRET,
      JWT_KEY_ID: data.JWT_KEY_ID || DEFAULT_DEV_JWT_KEY_ID,
      RATE_LIMIT_SECRET: data.RATE_LIMIT_SECRET || DEFAULT_DEV_RATE_LIMIT_SECRET,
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
