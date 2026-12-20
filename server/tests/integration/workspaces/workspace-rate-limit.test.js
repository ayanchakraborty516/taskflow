import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';
import { cleanTestDatabase, disconnectTestPrisma } from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';

describe('Integration: Workspace Rate Limiting', () => {
  const testPassword = 'Password123!@#';
  let user;
  let token;

  beforeEach(async () => {
    process.env.TEST_RATE_LIMIT = '1';
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    user = await userRepository.createUser({
      email: 'ratelimit.ws@example.com',
      displayName: 'Rate Limiter',
      passwordHash,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: testPassword });

    token = loginRes.body.data.accessToken;
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('enforces rate limiting when workspace creation threshold is exceeded (HTTP 429)', async () => {
    // 10 allowed creation requests
    for (let i = 1; i <= 10; i++) {
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${token}`)
        .set('x-taskflow-client', 'web')
        .send({ name: `WS ${i}`, slug: `ws-rate-limit-${i}` });

      expect(res.status).toBe(201);
    }

    // 11th request must receive 429 RATE_LIMIT_EXCEEDED
    const rateLimitedRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'WS 11', slug: 'ws-rate-limit-11' });

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.success).toBe(false);
    expect(rateLimitedRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
