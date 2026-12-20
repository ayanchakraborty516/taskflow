import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import * as dbModule from '../src/database/connection.js';

describe('Dependency Readiness Verification Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('5a. GET /api/v1/ready correctly reports dependency failure (HTTP 503) when database is unavailable', async () => {
    // Mock database check returning failure
    vi.spyOn(dbModule, 'checkDatabaseReadiness').mockResolvedValue({
      isReady: false,
      error: 'connect ECONNREFUSED 127.0.0.1:5432',
    });

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('DEPENDENCY_NOT_READY');
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.checks.database.status).toBe('unreachable');
    expect(res.body.data.checks.database.error).toContain('ECONNREFUSED');
  });

  it('5b. GET /api/v1/ready reports operational readiness (HTTP 200) when database is reachable', async () => {
    // Mock database check returning success
    vi.spyOn(dbModule, 'checkDatabaseReadiness').mockResolvedValue({
      isReady: true,
      latencyMs: 3,
    });

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ready');
    expect(res.body.data.checks.database.status).toBe('connected');
    expect(typeof res.body.data.checks.database.latencyMs).toBe('number');
  });
});
