import { z } from 'zod';

const developmentSecret = 'taskflow_super_secret_jwt_development_key_32_chars';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  DATABASE_URL: z.string().url().refine((value) => /^postgres(ql)?:\/\//.test(value), 'Use a PostgreSQL connection URL').optional(),
  JWT_SECRET: z.string().min(32).default(developmentSecret),
  JWT_EXPIRES_IN: z.string().regex(/^\d+(s|m|h|d)$/, 'Use an expiry such as 15m').default('15m'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CLIENT_URL: z.string().default('http://localhost:5173').transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
}).superRefine((env, ctx) => {
  for (const origin of env.CLIENT_URL) {
    try {
      const url = new URL(origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) throw new Error();
      if (env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error();
    } catch {
      ctx.addIssue({ code: 'custom', path: ['CLIENT_URL'], message: 'Use exact origins without paths or trailing slashes; production requires HTTPS' });
    }
  }
  if (!env.CLIENT_URL.length) ctx.addIssue({ code: 'custom', path: ['CLIENT_URL'], message: 'At least one frontend origin is required' });
  if (env.NODE_ENV === 'production') {
    if (env.JWT_SECRET === developmentSecret || /your_|change.?me|placeholder|example|development/i.test(env.JWT_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Generate a unique random production secret of at least 32 characters' });
    }
    if (!env.DATABASE_URL) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL must be explicitly configured in production' });
    if (env.DATABASE_URL && URL.canParse(env.DATABASE_URL)) {
      const database = new URL(env.DATABASE_URL);
      if (!['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) && !['require', 'verify-ca', 'verify-full'].includes(database.searchParams.get('sslmode'))) {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Remote production PostgreSQL connections must require TLS' });
      }
    }
  }
}).transform((env) => ({ ...env, DATABASE_URL: env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/taskflow?schema=public' }));
