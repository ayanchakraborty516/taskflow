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

describe('Integration: Logout All Devices (POST /api/v1/auth/logout-all)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUserA;
  let testUserB;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUserA = await userRepository.createUser({
      email: 'user.a@example.com',
      displayName: 'User A',
      passwordHash,
    });
    testUserB = await userRepository.createUser({
      email: 'user.b@example.com',
      displayName: 'User B',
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

  it('1. successfully revokes all session families owned by the authenticated user and clears cookie', async () => {
    // User A logs in on 3 separate devices
    const device1 = await loginHelper(testUserA.email);
    const device2 = await loginHelper(testUserA.email);
    const device3 = await loginHelper(testUserA.email);

    // Verify 3 distinct families exist for User A
    const familiesBefore = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(familiesBefore.length).toBe(3);

    // User A executes logout-all from Device 1
    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${device1.accessToken}`)
      .set('Cookie', device1.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'All active sessions have been revoked successfully.'
    );

    // Verify cookie cleared on current browser
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const clearedCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(clearedCookie).toBeDefined();

    // Verify all 3 families and all child sessions for User A are revoked
    const familiesAfter = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(familiesAfter.length).toBe(0);

    const sessionsAfter = await prisma.session.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(sessionsAfter.length).toBe(0);

    // Verify Device 2 and Device 3 cannot refresh
    const refresh2 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', device2.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(refresh2.status).toBe(401);
    expect(refresh2.body.error.code).toBe('SESSION_FAMILY_REVOKED');

    const refresh3 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', device3.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(refresh3.status).toBe(401);
    expect(refresh3.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('2. logout-all for User A leaves User B sessions completely untouched and active', async () => {
    const userASession = await loginHelper(testUserA.email);
    const userBSession = await loginHelper(testUserB.email);
    expect(userBSession.accessToken).toBeDefined();

    // User A logs out of all devices
    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${userASession.accessToken}`)
      .set('Cookie', userASession.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(res.status).toBe(200);

    // User B families and sessions remain active
    const userBFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserB.id, revokedAt: null },
    });
    expect(userBFamilies.length).toBe(1);

    // User B refresh still succeeds
    const refreshB = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', userBSession.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(refreshB.status).toBe(200);
  });

  it('3. rejects forged userId in request body and strictly uses authenticated JWT subject', async () => {
    const userASession = await loginHelper(testUserA.email);
    const userBSession = await loginHelper(testUserB.email);
    expect(userBSession.accessToken).toBeDefined();

    // User A sends body with userId set to User B (attempting unauthorized cross-user logout)
    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${userASession.accessToken}`)
      .set('Cookie', userASession.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .send({ userId: testUserB.id });

    expect(res.status).toBe(200);

    // Verify User A was logged out, NOT User B
    const userAFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(userAFamilies.length).toBe(0);

    const userBFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserB.id, revokedAt: null },
    });
    expect(userBFamilies.length).toBe(1);
  });

  it('4. revoked JWT access token is rejected by the stateful gate (requireActiveSession)', async () => {
    const login = await loginHelper(testUserA.email);

    // Logout all
    await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${login.accessToken}`)
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    // Attempting to call logout-all again with the now-revoked JWT
    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${login.accessToken}`)
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_REVOKED');
  });

  it('5. concurrent login and logout-all serialize correctly on user row lock without orphaned sessions', async () => {
    const initialLogin = await loginHelper(testUserA.email);

    // Fire login and logout-all simultaneously for testUserA
    const [loginRes, logoutAllRes] = await Promise.all([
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

    expect(loginRes.status).toBe(200);
    expect(logoutAllRes.status).toBe(200);

    // Because both serialize on User row lock (FOR UPDATE), either:
    // Case 1: logout-all ran first, then login committed (1 active family)
    // Case 2: login ran first, then logout-all committed (0 active families)
    // Under no circumstances can there be an orphaned state or deadlock!
    const activeFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUserA.id, revokedAt: null },
    });
    expect(activeFamilies.length <= 1).toBe(true);
  });

  it('6. rejects request when authorization token is missing or malformed', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
