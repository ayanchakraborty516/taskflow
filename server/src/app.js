import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import env, { parseTrustProxy } from './config/env.js';
import corsOptions from './config/cors.js';
import logger from './config/logger.js';
import healthRouter from './modules/health/health.routes.js';
import authRouter from './modules/auth/auth.routes.js';
import workspaceRouter from './modules/workspaces/workspace.routes.js';
import notFoundMiddleware from './middleware/notFound.js';
import errorHandlerMiddleware from './middleware/errorHandler.js';

export const app = express();

// Trust proxy configuration for accurate client IP identification (e.g., rate limiting behind reverse proxies)
app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

// Security HTTP headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

export const httpLogSerializers = {
  req(req) {
    const rawUrl = typeof req?.url === 'string' ? req.url : '';
    const pathOnly = rawUrl.split('?')[0];
    return {
      id: req?.id,
      method: req?.method,
      url: pathOnly,
    };
  },
  res(res) {
    return { statusCode: res?.statusCode };
  },
};

// Request logging (silent during automated tests; mounted before CORS so blocked origins are logged)
if (env.NODE_ENV !== 'test') {
  app.use(
    pinoHttp({
      logger,
      serializers: httpLogSerializers,
      customLogLevel: (_req, res, err) => {
        if (res.statusCode >= 500 || err) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );
}

// Cross-Origin Resource Sharing
app.use(cors(corsOptions));

// Request body payload limits
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Cookie parsing for authentication tokens
app.use(cookieParser());

// API Routes mounted under /api/v1
app.use('/api/v1', healthRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/workspaces', workspaceRouter);

// Fallback 404 handler
app.use(notFoundMiddleware);

// Centralized error handling
app.use(errorHandlerMiddleware);

export default app;
