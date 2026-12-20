import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';

describe('Integration: Authenticated Identity Endpoint (GET /api/v1/auth/me)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.me@example.com',
      displayName: 'Alex Me',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async (email = 'alex.me@example.com', password = testPassword) => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });

    return {
      accessToken: res.body.data.accessToken,
      user: res.body.data.user,
    };
  };

  it('1. returns public user DTO for valid, active session and excludes all sensitive fields', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toBeDefined();

    const user = res.body.data.user;
    expect(user.id).toBe(testUser.id);
    expect(user.email).toBe('alex.me@example.com');
    expect(user.displayName).toBe('Alex Me');
    expect(user.createdAt).toBeDefined();

    // Security assertions: absolutely no internal or secret fields leaked
    expect(user.passwordHash).toBeUndefined();
    expect(user.refreshTokenHash).toBeUndefined();
    expect(user.deactivatedAt).toBeUndefined();
    expect(user.sessionId).toBeUndefined();
    expect(user.familyId).toBeUndefined();
    expect(user.isActive).toBeUndefined();
    expect(res.body.data.session).toBeUndefined();
    expect(res.body.data.family).toBeUndefined();
  });

  it('2. rejects request with missing or malformed Authorization header (HTTP 401)', async () => {
    const res1 = await request(app).get('/api/v1/auth/me');
    expect(res1.status).toBe(401);
    expect(res1.body.error.code).toBe('UNAUTHORIZED');

    const res2 = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Basic 12345');
    expect(res2.status).toBe(401);
    expect(res2.body.error.code).toBe('INVALID_TOKEN');
  });

  it('3. rejects request when session has been revoked (HTTP 401 SESSION_REVOKED)', async () => {
    const login = await loginHelper();

    // Revoke the session in database
    await prisma.session.updateMany({
      where: { userId: testUser.id },
      data: { revokedAt: new Date() },
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_REVOKED');
  });

  it('4. rejects request when session family has been revoked (HTTP 401 SESSION_FAMILY_REVOKED)', async () => {
    const login = await loginHelper();

    // Revoke the session family in database
    await prisma.sessionFamily.updateMany({
      where: { userId: testUser.id },
      data: { revokedAt: new Date() },
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('5. rejects request when session sliding expiration has elapsed (HTTP 401 SESSION_EXPIRED)', async () => {
    const login = await loginHelper();

    // Artificially expire the session
    await prisma.session.updateMany({
      where: { userId: testUser.id },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('6. rejects request when session family absolute expiration has elapsed (HTTP 401 SESSION_EXPIRED)', async () => {
    const login = await loginHelper();

    // Artificially expire the session family
    await prisma.sessionFamily.updateMany({
      where: { userId: testUser.id },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('7. rejects request and returns HTTP 403 when user account has been deactivated', async () => {
    const login = await loginHelper();

    // Deactivate user account
    await prisma.user.update({
      where: { id: testUser.id },
      data: { isActive: false },
    });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
  });
});
