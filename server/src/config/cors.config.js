import env from './env.config.js';
import { ForbiddenError } from '../utils/api-error.util.js';

const devOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
];

const configuredProdOrigins = env.CLIENT_URL;

const allowedOrigins = env.NODE_ENV === 'production'
  ? configuredProdOrigins.length > 0 ? configuredProdOrigins : ['http://localhost:5173']
  : [...devOrigins, ...configuredProdOrigins];

export const isAllowedOrigin = (origin) => allowedOrigins.includes(origin);

export const corsOptions = {
  origin: (origin, callback) => {
    // Permit requests with no origin (e.g. mobile apps, curl, server-to-server)
    if (!origin || isAllowedOrigin(origin)) {
      return callback(null, true);
    }

    return callback(new ForbiddenError('This origin is not permitted.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id'],
  exposedHeaders: ['X-Request-Id', 'Retry-After'],
  maxAge: 600,
};

export default corsOptions;

