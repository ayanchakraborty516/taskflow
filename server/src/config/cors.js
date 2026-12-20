import env from './env.js';
import AppError from '../utils/AppError.js';

const parseAllowedOrigins = originString => {
  if (!originString) return ['http://localhost:5173'];
  return originString
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
};

const allowedOrigins = parseAllowedOrigins(env.CLIENT_ORIGIN);

export const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser requests with no origin (e.g. mobile, server-to-server, health probes)
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // Allow localhost during non-production development
    if (env.NODE_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin)) {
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
  exposedHeaders: ['Content-Range', 'X-Total-Count'],
  maxAge: 86400, // 24 hours
};

export default corsOptions;
