import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';

describe('Integration: CORS Preflight & Custom Header Support', () => {
  it('1. permits OPTIONS preflight with x-taskflow-client header from trusted origin', async () => {
    const res = await request(app)
      .options('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-taskflow-client');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-headers']).toBeDefined();

    const allowedHeaders = res.headers['access-control-allow-headers']
      .toLowerCase()
      .split(',')
      .map(h => h.trim());
    expect(allowedHeaders).toContain('x-taskflow-client');
  });

  it('2. permits OPTIONS preflight for standard allowed headers', async () => {
    const res = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const allowedHeaders = res.headers['access-control-allow-headers']
      .toLowerCase()
      .split(',')
      .map(h => h.trim());
    expect(allowedHeaders).toContain('content-type');
    expect(allowedHeaders).toContain('authorization');
  });

  it('3. blocks preflight requests from unauthorized untrusted origins', async () => {
    const res = await request(app)
      .options('/api/v1/auth/refresh')
      .set('Origin', 'https://malicious-site.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-taskflow-client');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
