import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import env from './config/env.config.js';
import corsOptions from './config/cors.config.js';
import logger from './utils/logger.util.js';
import { NotFoundError } from './utils/api-error.util.js';
import errorMiddleware from './middlewares/error.middleware.js';
import apiRouter from './routes/index.js';
import { protectMutation } from './middlewares/csrf.middleware.js';
import { rateLimit } from './middlewares/rate-limit.middleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
const apiRateLimit = rateLimit(300, 60 * 1000);
app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY);
app.use((req, res, next) => {
  req.id = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
});

// Security HTTP headers with modern CSP support
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// Cross-Origin Resource Sharing
app.use(cors(corsOptions));

// HTTP Request logging
if (env.NODE_ENV !== 'test') {
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (req, res, err) => {
        if (res.statusCode >= 500 || err) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );
}

// Body and cookie parsing
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());

// Mount application API routes
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
}, protectMutation);
app.use('/api', (req, res, next) => req.path.startsWith('/health') ? next() : apiRateLimit(req, res, next));
app.use('/api', apiRouter);

// Serve static frontend assets in production if built
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, setHeaders: (res, file) => {
    res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
  } }));

  // SPA fallback for HTML5 client-side navigation
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.accepts('html') && !path.extname(req.path) && !/^\/(api|socket\.io)(\/|$)/.test(req.path)) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(path.join(clientDist, 'index.html'));
    }
    next();
  });
}

// Root endpoint status check (when backend is accessed directly)
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'TaskFlow API Server is running',
    version: '2.0.0',
    endpoints: {
      health: '/api/health',
      auth: '/api/auth',
      workspaces: '/api/workspaces',
      projects: '/api/projects',
      tasks: '/api/tasks',
      dashboard: '/api/dashboard',
    },
  });
});

// Fallback 404 handler for unmatched API routes
app.use((req, res, next) => {
  next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} not found`));
});

// Centralized error handling middleware
app.use(errorMiddleware);

export default app;
