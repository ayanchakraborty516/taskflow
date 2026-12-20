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
import { REFRESH_COOKIE_NAME } from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Revocation Race Conditions & Concurrency (revocation-race.test.js)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUserA;
  let testUserB;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUserA = await userRepository.createUser({
      email: 'race.a@example.com',
      displayName: 'Race User A',
      passwordHash,
    });
    testUserB = await userRepository.createUser({
      email: 'race.b@example.com',
      displayName: 'Race User B',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async (email, password = testPassword) => {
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

  it('1. concurrent refresh and logout serialize without deadlocks and leave family revoked', async () => {
    const login = await loginHelper(testUserA.email);

    // Fire refresh and logout simultaneously on the same session family
    const [refreshRes, logoutRes] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
      request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
    ]);

    expect(logoutRes.status).toBe(200);

    // Refresh will either be 200 (if it acquired family lock before logout)
    // or 401 SESSION_FAMILY_REVOKED (if logout acquired family lock first)
    expect([200, 401].includes(refreshRes.status)).toBe(true);

    // Crucial Invariant: In the end, the family MUST be revoked in PostgreSQL
    const families = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(families.length).toBe(0);

    // Any subsequent refresh attempt is unconditionally rejected
    const finalRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(finalRefresh.status).toBe(401);
  });

  it('2. concurrent refresh and logout-all serialize without deadlocks and revoke all sessions', async () => {
    const login = await loginHelper(testUserA.email);

    // Fire refresh and logout-all concurrently
    const [refreshRes, logoutAllRes] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
      request(app)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${login.accessToken}`)
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
    ]);

    expect(logoutAllRes.status).toBe(200);
    expect([200, 401].includes(refreshRes.status)).toBe(true);

    // All families for User A must be revoked
    const activeFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(activeFamilies.length).toBe(0);
  });

  it('3. concurrent refresh and account deactivation ensures deactivated user receives no active tokens', async () => {
    const login = await loginHelper(testUserA.email);

    // Run deactivation and refresh simultaneously
    const [deactivateRes, refreshRes] = await Promise.all([
      userRepository.deactivateUser(testUserA.id),
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
    ]);

    expect(deactivateRes).toBeDefined();
    // Refresh will either return 403 ACCOUNT_DEACTIVATED or 401 (if family was revoked)
    expect([401, 403].includes(refreshRes.status)).toBe(true);

    // Verify 0 active sessions exist for deactivated user
    const activeSessions = await prisma.session.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(activeSessions.length).toBe(0);
  });

  it('4. two simultaneous logout requests on the same session family are idempotent and succeed (200)', async () => {
    const login = await loginHelper(testUserA.email);

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
      request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
  });

  it('5. no usable successor can be generated or used after a committed revocation', async () => {
    const login = await loginHelper(testUserA.email);

    // Rotate once to create a successor
    const rotate1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(rotate1.status).toBe(200);
    const cookies1 = rotate1.headers['set-cookie'];
    const cookie1 = cookies1.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const successorToken1 = cookie1.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )[1];

    // Explicitly logout from device
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${successorToken1}`)
      .set('X-TaskFlow-Client', 'web');

    expect(logoutRes.status).toBe(200);

    // Attempting refresh with successorToken1 must be rejected
    const failedRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${successorToken1}`)
      .set('X-TaskFlow-Client', 'web');

    expect(failedRefresh.status).toBe(401);
    expect(failedRefresh.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('6. revoking session family for User A never affects User B', async () => {
    const userA = await loginHelper(testUserA.email);
    const userB = await loginHelper(testUserB.email);

    // Logout User A
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', userA.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(200);

    // User B refresh succeeds without issue
    const refreshB = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', userB.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshB.status).toBe(200);
  });

  it('7. concurrent login and logout-all serialize cleanly via user row lock without deadlocks', async () => {
    // Initial login
    const initialLogin = await loginHelper(testUserA.email);

    // Concurrently fire a new login and logout-all for the same user
    const [newLoginRes, logoutAllRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email: testUserA.email,
        password: testPassword,
      }),
      request(app)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${initialLogin.accessToken}`)
        .set('Cookie', initialLogin.cookieHeader)
        .set('X-TaskFlow-Client', 'web'),
    ]);

    expect(newLoginRes.status).toBe(200);
    expect(logoutAllRes.status).toBe(200);

    // Both succeeded and serialized cleanly without deadlock (40P01)
    // The state in PostgreSQL is deterministic:
    // If logout-all ran second, 0 active families remain.
    // If login ran second, exactly 1 active family remains.
    const activeFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect([0, 1].includes(activeFamilies.length)).toBe(true);
  });
});
