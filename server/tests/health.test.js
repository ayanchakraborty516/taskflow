import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';

describe('Health and Routing Foundation Tests', () => {
  it('1. GET /api/v1/health responds with 200 and healthy service payload', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.service).toBe('taskflow-api');
    expect(res.body.data.version).toBe('2.0.0');
    expect(typeof res.body.data.uptimeSeconds).toBe('number');
    expect(typeof res.body.data.timestamp).toBe('string');
  });

  it('2. Unknown API routes return 404 with structured AppError JSON', async () => {
    const res = await request(app).get('/api/v1/unmapped-endpoint-xyz');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toContain(
      'Endpoint GET /api/v1/unmapped-endpoint-xyz not found'
    );
  });
});
