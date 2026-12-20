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
import { tokenService } from '../../../src/modules/auth/token.service.js';
import { REFRESH_COOKIE_NAME } from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Replay Policy & Regression Review (replay-regression.test.js)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.replay@example.com',
      displayName: 'Alex Replay',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async (
    email = 'alex.replay@example.com',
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

  it('A. immediate duplicate refresh within grace window (<=3s) returns 409 and does not revoke family', async () => {
    const login = await loginHelper();

    // First rotation succeeds
    const rotate1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(rotate1.status).toBe(200);

    // Duplicate immediate retry (e.g. React StrictMode or double-click within milliseconds)
    const duplicateRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.error.code).toBe('CONCURRENT_REFRESH_IN_PROGRESS');

    // Crucial: The session family must NOT be revoked for a concurrent collision!
    const familyInDb = await prisma.sessionFamily.findFirst({
      where: { userId: testUser.id },
    });
    expect(familyInDb.revokedAt).toBeNull();
  });

  it('A2. immediate duplicate refresh within grace window (<=3s) with DIFFERENT User-Agent triggers immediate replay detection', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', 'LegitimateBrowser/1.0')
      .send({
        email: 'alex.replay@example.com',
        password: testPassword,
      });

    const cookies = loginRes.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )[1];
    const cookieHeader = `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`;

    // First rotation from same client succeeds
    const rotate1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('User-Agent', 'LegitimateBrowser/1.0')
      .set('X-TaskFlow-Client', 'web');
    expect(rotate1.status).toBe(200);

    // Attacker immediate replay within grace window (<1s) from a different User-Agent
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('User-Agent', 'MaliciousScraper/2.0')
      .set('X-TaskFlow-Client', 'web');

    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('SESSION_REVOKED_REPLAY_DETECTED');

    // Crucial: The session family MUST be revoked because of client context mismatch!
    const familyInDb = await prisma.sessionFamily.findFirst({
      where: { userId: testUser.id },
    });
    expect(familyInDb.revokedAt).not.toBeNull();
  });

  it('A3. immediate duplicate refresh within grace window (<=3s) during mobile network handover (matching User-Agent) returns 409 and does not revoke family', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', 'MobileApp/1.0')
      .send({
        email: 'alex.replay@example.com',
        password: testPassword,
      });

    const cookies = loginRes.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )[1];
    const cookieHeader = `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`;

    // First rotation on Wi-Fi succeeds
    const rotate1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('User-Agent', 'MobileApp/1.0')
      .set('X-TaskFlow-Client', 'web');
    expect(rotate1.status).toBe(200);

    // Duplicate retry due to network timeout right as client switches to Cellular (matching UA)
    const duplicateRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('User-Agent', 'MobileApp/1.0')
      .set('X-TaskFlow-Client', 'web');

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.error.code).toBe('CONCURRENT_REFRESH_IN_PROGRESS');

    // Invariant: Session family must NOT be revoked for a benign network handover retry!
    const familyInDb = await prisma.sessionFamily.findFirst({
      where: { userId: testUser.id },
    });
    expect(familyInDb.revokedAt).toBeNull();
  });

  it('B. delayed legitimate refresh with active rotated token succeeds normally', async () => {
    const login = await loginHelper();

    // First rotation
    const rotate1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(rotate1.status).toBe(200);
    const cookies1 = rotate1.headers['set-cookie'];
    const successorCookie = cookies1.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));

    // Subsequent rotation using the active successor token
    const rotate2 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', successorCookie)
      .set('X-TaskFlow-Client', 'web');

    expect(rotate2.status).toBe(200);
    expect(rotate2.body.success).toBe(true);
    expect(rotate2.body.data.accessToken).toBeDefined();
  });

  it('C. lost refresh response / retry after network timeout within grace window does not revoke family', async () => {
    const login = await loginHelper();

    // Rotation commits in backend
    const rotateRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(rotateRes.status).toBe(200);

    // Client retried after 100ms because of a connection drop before receiving headers
    const retryRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(retryRes.status).toBe(409);

    // Family remains healthy and active
    const family = await prisma.sessionFamily.findFirst({
      where: { userId: testUser.id },
    });
    expect(family.revokedAt).toBeNull();
  });

  it('E. stolen-token replay (>3s elapsed) revokes family in DB and cannot be rolled back', async () => {
    const login = await loginHelper();

    // Rotate once
    const rotateRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(rotateRes.status).toBe(200);

    // Artificially simulate 10 seconds passing since revocation of initial token
    const initialTokenHash = tokenService.hashRefreshToken(login.rawRefreshToken);
    await prisma.session.update({
      where: { refreshTokenHash: initialTokenHash },
      data: { revokedAt: new Date(Date.now() - 10000) },
    });

    // Attacker replays consumed token
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('SESSION_REVOKED_REPLAY_DETECTED');

    // PostgreSQL Verification: Rollback trap defense
    const familyInDb = await prisma.sessionFamily.findFirst({
      where: { userId: testUser.id },
    });
    expect(familyInDb.revokedAt).not.toBeNull();
  });

  it('F. refresh after intentional logout returns SESSION_FAMILY_REVOKED (no false-positive replay alert)', async () => {
    const login = await loginHelper();

    // Logout
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(logoutRes.status).toBe(200);

    // Refresh after logout
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('G. refresh after logout-all returns SESSION_FAMILY_REVOKED', async () => {
    const login = await loginHelper();

    // Logout-all
    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${login.accessToken}`)
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');
    expect(logoutAllRes.status).toBe(200);

    // Refresh after logout-all
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });
});
