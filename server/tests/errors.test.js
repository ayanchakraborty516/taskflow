import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { errorHandlerMiddleware } from '../src/middleware/errorHandler.js';
import { AppError } from '../src/utils/AppError.js';
import * as envModule from '../src/config/env.js';

describe('Centralized Error Handling & Sanitization Tests', () => {
  it('3a. Sanitizes unexpected internal errors in production mode without leaking stack traces or internal messages', async () => {
    // Temporarily mock NODE_ENV as production
    const originalEnv = envModule.env.NODE_ENV;
    envModule.env.NODE_ENV = 'production';

    const testApp = express();
    testApp.get('/test-crash', (_req, _res, _next) => {
      // Simulate raw internal crash (e.g. database syntax error or secret leakage)
      throw new Error(
        'FATAL: Database connection string secret_pass_123 failed at pg.connect'
      );
    });
    testApp.use(errorHandlerMiddleware);

    const res = await request(testApp).get('/test-crash');

    // Restore environment
    envModule.env.NODE_ENV = originalEnv;

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.body.error.message).toBe(
      'An unexpected error occurred. Please try again later.'
    );
    expect(res.body.error.message).not.toContain('secret_pass_123');
    expect(res.body.error.stack).toBeUndefined();
  });

  it('3b. Retains descriptive operational error codes for valid client errors', async () => {
    const testApp = express();
    testApp.get('/test-bad-request', (_req, _res, next) => {
      next(
        AppError.badRequest(
          'Invalid workspace identifier provided',
          'INVALID_WORKSPACE_ID'
        )
      );
    });
    testApp.use(errorHandlerMiddleware);

    const res = await request(testApp).get('/test-bad-request');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_WORKSPACE_ID');
    expect(res.body.error.message).toBe('Invalid workspace identifier provided');
  });
});
