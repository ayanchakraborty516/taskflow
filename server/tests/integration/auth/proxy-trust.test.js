import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import app from '../../../src/app.js';
import { parseTrustProxy } from '../../../src/config/env.js';

describe('Integration: Proxy Trust & Client IP Configuration', () => {
  it('1. default app configuration ignores spoofed X-Forwarded-For header when trust proxy is false', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('X-Forwarded-For', '203.0.113.195');

    expect(res.status).toBe(200);
    expect(app.get('trust proxy')).toBe(false);
  });

  it('2. express instance with parseTrustProxy(1) trusts X-Forwarded-For client IP', async () => {
    const proxyApp = express();
    proxyApp.set('trust proxy', parseTrustProxy('1'));

    let capturedIp = null;
    proxyApp.get('/test-ip', (req, res) => {
      capturedIp = req.ip;
      res.status(200).json({ ip: req.ip });
    });

    const res = await request(proxyApp)
      .get('/test-ip')
      .set('X-Forwarded-For', '203.0.113.195');

    expect(res.status).toBe(200);
    expect(capturedIp).toBe('203.0.113.195');
    expect(res.body.ip).toBe('203.0.113.195');
  });

  it('3. express instance with parseTrustProxy(false) rejects spoofed X-Forwarded-For', async () => {
    const untrustedApp = express();
    untrustedApp.set('trust proxy', parseTrustProxy('false'));

    let capturedIp = null;
    untrustedApp.get('/test-ip', (req, res) => {
      capturedIp = req.ip;
      res.status(200).json({ ip: req.ip });
    });

    const res = await request(untrustedApp)
      .get('/test-ip')
      .set('X-Forwarded-For', '203.0.113.195');

    expect(res.status).toBe(200);
    expect(capturedIp).not.toBe('203.0.113.195');
  });
});
