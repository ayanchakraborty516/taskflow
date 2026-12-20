import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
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
import { tokenService } from '../../../src/modules/auth/token.service.js';
import { authService } from '../../../src/modules/auth/auth.service.js';
import { REFRESH_COOKIE_NAME } from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Current-Device Logout (POST /api/v1/auth/logout)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.logout@example.com',
      displayName: 'Alex Logout',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async (
    email = 'alex.logout@example.com',
    password = testPassword
  ) => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });

    const cookies = res.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )[1];

    return {
      accessToken: res.body.data.accessToken,
      rawRefreshToken,
      cookieHeader: `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`,
      user: res.body.data.user,
    };
  };

  it('1. successfully logs out, revokes SessionFamily and child Sessions, and clears HttpOnly cookie', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe('Logged out successfully.');

    // Verify Set-Cookie header clears the cookie
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const clearedCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(clearedCookie).toBeDefined();
    expect(
      clearedCookie.includes('Expires=Thu, 01 Jan 1970') ||
        clearedCookie.includes('Max-Age=0') ||
        clearedCookie.includes(`${REFRESH_COOKIE_NAME}=;`)
    ).toBe(true);

    // Verify Session and SessionFamily are revoked in database
    const tokenHash = tokenService.hashRefreshToken(login.rawRefreshToken);
    const sessionInDb = await prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { family: true },
    });

    expect(sessionInDb.revokedAt).not.toBeNull();
    expect(sessionInDb.family.revokedAt).not.toBeNull();
    expect(sessionInDb.userId).toBe(testUser.id);

    // Verify that subsequent refresh with the logged-out token is rejected
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('2. missing cookie returns a safe, idempotent 200 response and clears cookie', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe('Logged out successfully.');

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const clearedCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(clearedCookie).toBeDefined();
  });

  it('3. repeated logout is idempotent, safe, and does not treat duplicate logout as token compromise', async () => {
    const login = await loginHelper();

    // First logout
    const res1 = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(res1.status).toBe(200);

    // Second logout with same cookie
    const res2 = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(res2.status).toBe(200);
    expect(res2.body.success).toBe(true);
    expect(res2.body.data.message).toBe('Logged out successfully.');
  });

  it('4. logout on one device does not affect sessions on other devices for the same user', async () => {
    // Device 1 login
    const login1 = await loginHelper();
    // Device 2 login
    const login2 = await loginHelper();

    const tokenHash1 = tokenService.hashRefreshToken(login1.rawRefreshToken);
    const tokenHash2 = tokenService.hashRefreshToken(login2.rawRefreshToken);

    const session1Before = await prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash1 },
    });
    const session2Before = await prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash2 },
    });

    expect(session1Before.familyId).not.toBe(session2Before.familyId);

    // Logout Device 1
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login1.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(res.status).toBe(200);

    // Verify Device 1 family revoked
    const family1 = await prisma.sessionFamily.findUnique({
      where: { id: session1Before.familyId },
    });
    expect(family1.revokedAt).not.toBeNull();

    // Verify Device 2 family remains active
    const family2 = await prisma.sessionFamily.findUnique({
      where: { id: session2Before.familyId },
    });
    expect(family2.revokedAt).toBeNull();

    // Device 2 refresh still succeeds
    const refresh2 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login2.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(refresh2.status).toBe(200);
  });

  it('5. database revocation failure does not report success and propagates 500 error', async () => {
    const login = await loginHelper();

    const spy = vi
      .spyOn(authService, 'logout')
      .mockRejectedValueOnce(new Error('PostgreSQL connection dropped'));

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);

    // Cookie clearing attempted on error
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();

    spy.mockRestore();
  });

  it('6. rejects logout when custom CSRF header is missing (HTTP 400)', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
  });

  it('7. rejects logout from an untrusted Origin (HTTP 403)', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .set('Origin', 'https://attacker-origin.com');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });
});
