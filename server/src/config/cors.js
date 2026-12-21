import env from './env.js';
import AppError from '../utils/AppError.js';

export const parseAllowedOrigins = originString => {
  if (!originString) return ['http://localhost:5173'];
  return originString
    .split(',')
    .map(o => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
};

export const allowedOrigins = parseAllowedOrigins(env.CLIENT_ORIGIN);

export const isOriginAllowed = origin => {
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, '');
  if (allowedOrigins.includes(normalized)) return true;
  if (env.NODE_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(normalized)) {
    return true;
  }
  return false;
};

export const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }

    return callback(
      AppError.forbidden(
        `CORS blocked: Origin ${origin} not permitted.`,
        'FORBIDDEN_ORIGIN'
      )
    );
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'x-workspace-id',
    'x-taskflow-client',
  ],
  exposedHeaders: ['Content-Range', 'X-Total-Count', 'Content-Disposition'],
  maxAge: 86400, // 24 hours
};

export default corsOptions;
