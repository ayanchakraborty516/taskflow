import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';
import { cleanTestDatabase, disconnectTestPrisma } from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';
import { REFRESH_COOKIE_NAME } from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Authenticated Password Change (POST /api/v1/auth/change-password)', () => {
  const initialPassword = 'InitialPassword123!';
  const newPassword = 'UpgradedPassword456!';
  let testUser;
  let sessionData;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(initialPassword);
    testUser = await userRepository.createUser({
      email: 'change.password.user@example.com',
      displayName: 'Change Password User',
      passwordHash,
      isActive: true,
    });

    // Log in to establish an active session
    const res = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: initialPassword,
    });

    const cookies = res.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie?.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )?.[1];

    sessionData = {
      accessToken: res.body.data.accessToken,
      rawRefreshToken,
      cookieHeader: `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`,
    };
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. successfully changes password, clears refresh cookie, revokes active sessions, and permits login with new password', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${sessionData.accessToken}`)
      .set('Cookie', sessionData.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .send({
        currentPassword: initialPassword,
        newPassword,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'Your password has been changed successfully. All active sessions have been revoked.'
    );

    // Verify cookie cleared in response headers
    const setCookieHeaders = res.headers['set-cookie'];
    expect(setCookieHeaders).toBeDefined();
    const clearedCookie = setCookieHeaders.find(c =>
      c.startsWith(`${REFRESH_COOKIE_NAME}=;`)
    );
    expect(clearedCookie).toBeDefined();

    // Verify previous session family is now revoked in database
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', sessionData.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');

    // Verify login with new password succeeds
    const loginWithNew = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: newPassword,
    });
    expect(loginWithNew.status).toBe(200);

    // Verify login with old password fails
    const loginWithOld = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: initialPassword,
    });
    expect(loginWithOld.status).toBe(401);
    expect(loginWithOld.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('2. rejects request when currentPassword is incorrect (HTTP 401 INVALID_CREDENTIALS)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${sessionData.accessToken}`)
      .set('Cookie', sessionData.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .send({
        currentPassword: 'WrongPassword999!',
        newPassword,
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('3. rejects identical password reuse with HTTP 400 PASSWORD_REUSE_FORBIDDEN', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${sessionData.accessToken}`)
      .set('Cookie', sessionData.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .send({
        currentPassword: initialPassword,
        newPassword: initialPassword,
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('PASSWORD_REUSE_FORBIDDEN');
  });

  it('4. rejects unauthenticated request with HTTP 401 AUTHENTICATION_REQUIRED', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('X-TaskFlow-Client', 'web')
      .send({
        currentPassword: initialPassword,
        newPassword,
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('5. rejects request missing CSRF header with HTTP 400 MISSING_REQUIRED_HEADER', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${sessionData.accessToken}`)
      .send({
        currentPassword: initialPassword,
        newPassword,
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
  });

  it('6. rejects new password shorter than 10 characters with HTTP 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${sessionData.accessToken}`)
      .set('Cookie', sessionData.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .send({
        currentPassword: initialPassword,
        newPassword: 'short',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
