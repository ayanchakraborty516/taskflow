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

describe('Integration: Refresh Token Rotation & Session Security (POST /api/v1/auth/refresh)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.refresh@example.com',
      displayName: 'Alex Refresh',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async (
    email = 'alex.refresh@example.com',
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

  // =========================================================================
  // Group A: Valid Rotation
  // =========================================================================
  describe('Group A: Valid Rotation', () => {
    it('rebinds a rotated JWT only to the same family’s active cookie, without extending expiry', async () => {
      const login = await loginHelper();
      const otherDevice = await loginHelper();
      const claims = tokenService.verifyAccessToken(login.accessToken);
      const expiresAt = Math.floor(Date.now() / 1000) + 90;
      const prior = tokenService.generateAccessToken({
        userId: claims.sub,
        sessionId: claims.sid,
        expiresAt,
      });
      const rotation = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web')
        .expect(200);
      const currentCookie = rotation.headers['set-cookie'][0].split(';')[0];
      const current = tokenService.verifyAccessToken(rotation.body.data.accessToken);
      const denied = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${prior}`)
        .expect(401);
      expect(denied.body.error.code).toBe('SESSION_ROTATED');

      const sync = () =>
        request(app).post('/api/v1/auth/sync').set('Authorization', `Bearer ${prior}`);
      await sync().set('Cookie', currentCookie).expect(400);
      await sync().set('X-TaskFlow-Client', 'web').expect(401);
      await sync()
        .set('X-TaskFlow-Client', 'web')
        .set('Cookie', otherDevice.cookieHeader)
        .expect(401);
      await sync()
        .set('X-TaskFlow-Client', 'web')
        .set('Cookie', login.cookieHeader)
        .expect(401);

      const result = await sync()
        .set('X-TaskFlow-Client', 'web')
        .set('Cookie', currentCookie)
        .expect(200);
      expect(result.headers['set-cookie']).toBeUndefined();
      expect(result.headers['cache-control']).toContain('no-store');
      expect(tokenService.verifyAccessToken(result.body.data.accessToken)).toMatchObject({
        sub: claims.sub,
        sid: current.sid,
        exp: expiresAt,
      });
      await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${result.body.data.accessToken}`)
        .expect(200);
      await request(app)
        .post('/api/v1/auth/logout')
        .set('X-TaskFlow-Client', 'web')
        .set('Cookie', currentCookie)
        .expect(200);
      await sync()
        .set('X-TaskFlow-Client', 'web')
        .set('Cookie', currentCookie)
        .expect(401);
    });

    it('1. successfully rotates refresh token, returns new JWT and sets rotated HttpOnly cookie', async () => {
      const login = await loginHelper();

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();

      const { accessToken, expiresIn } = res.body.data;
      expect(accessToken).toBeDefined();
      expect(typeof accessToken).toBe('string');
      expect(expiresIn).toBe(900);

      // Verify no sensitive fields leaked in JSON payload
      expect(res.body.data.rawRefreshToken).toBeUndefined();
      expect(res.body.data.user).toBeUndefined();

      // Verify rotated HttpOnly cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const rotatedCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
      expect(rotatedCookie).toBeDefined();
      expect(rotatedCookie).toContain('HttpOnly');

      const match = rotatedCookie.match(new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`));
      const rotatedRawToken = match[1];
      expect(rotatedRawToken).not.toBe(login.rawRefreshToken);

      // Verify predecessor session is revoked in database
      const oldSession = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(login.rawRefreshToken) },
      });
      expect(oldSession.revokedAt).not.toBeNull();

      // Verify successor session exists and shares the same session family
      const newSession = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(rotatedRawToken) },
      });
      expect(newSession).toBeDefined();
      expect(newSession.revokedAt).toBeNull();
      expect(newSession.familyId).toBe(oldSession.familyId);
      expect(newSession.userId).toBe(testUser.id);

      // Verify new JWT contains successor sessionId and userId
      const decoded = tokenService.verifyAccessToken(accessToken);
      expect(decoded.sub).toBe(testUser.id);
      expect(decoded.sid).toBe(newSession.id);
    });
  });

  // =========================================================================
  // Group B: Concurrency Collision
  // =========================================================================
  describe('Group B: Concurrency Collision', () => {
    it('2. handles 5 concurrent requests with same token: exactly 1 succeeds (200), 4 return 409 collision, no duplicate successors', async () => {
      const login = await loginHelper();

      // Fire 5 simultaneous refresh requests with the identical refresh token
      const promises = Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/v1/auth/refresh')
          .set('Cookie', login.cookieHeader)
          .set('X-TaskFlow-Client', 'web')
      );

      const responses = await Promise.all(promises);

      const successes = responses.filter(r => r.status === 200);
      const collisions = responses.filter(r => r.status === 409);

      expect(successes.length).toBe(1);
      expect(collisions.length).toBe(4);

      collisions.forEach(res => {
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('CONCURRENT_REFRESH_IN_PROGRESS');
      });

      // Verify DB contains exactly 2 sessions for this user/family (1 initial + 1 successor)
      const allSessions = await prisma.session.findMany({
        where: { userId: testUser.id },
      });
      expect(allSessions.length).toBe(2);

      const activeSessions = allSessions.filter(s => s.revokedAt === null);
      expect(activeSessions.length).toBe(1);
    });
  });

  // =========================================================================
  // Group C: Revocation & User Status
  // =========================================================================
  describe('Group C: Revocation & User Status', () => {
    it('3. rejects refresh if session family is already revoked (HTTP 401 SESSION_FAMILY_REVOKED)', async () => {
      const login = await loginHelper();

      const session = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(login.rawRefreshToken) },
      });

      // Explicitly revoke family
      await prisma.sessionFamily.update({
        where: { id: session.familyId },
        data: { revokedAt: new Date() },
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('SESSION_FAMILY_REVOKED');
    });

    it('4. rejects refresh and returns HTTP 403 if user account has been deactivated', async () => {
      const login = await loginHelper();

      // Deactivate user account
      await prisma.user.update({
        where: { id: testUser.id },
        data: { isActive: false },
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });
  });

  // =========================================================================
  // Group D: Expiration Safeguards
  // =========================================================================
  describe('Group D: Expiration Safeguards', () => {
    it('5. rejects refresh if session has expired (HTTP 401 SESSION_EXPIRED)', async () => {
      const login = await loginHelper();

      // Expire the candidate session
      await prisma.session.update({
        where: { refreshTokenHash: tokenService.hashRefreshToken(login.rawRefreshToken) },
        data: { expiresAt: new Date(Date.now() - 60000) }, // 1 min ago
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('SESSION_EXPIRED');
    });

    it('6. rejects refresh if session family absolute expiration has passed (HTTP 401 SESSION_EXPIRED)', async () => {
      const login = await loginHelper();

      const session = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(login.rawRefreshToken) },
      });

      // Expire session family absolute lifetime
      await prisma.sessionFamily.update({
        where: { id: session.familyId },
        data: { expiresAt: new Date(Date.now() - 60000) },
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('SESSION_EXPIRED');
    });

    it('7. caps successor session expiration at session family absolute expiration', async () => {
      const login = await loginHelper();

      const session = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(login.rawRefreshToken) },
      });

      // Set family absolute expiry to only 2 days from now (less than 7-day sliding expiry)
      const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      await prisma.sessionFamily.update({
        where: { id: session.familyId },
        data: { expiresAt: twoDaysFromNow },
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(200);

      const cookies = res.headers['set-cookie'];
      const rotatedCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
      const match = rotatedCookie.match(new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`));
      const rotatedRawToken = match[1];

      const successorSession = await prisma.session.findUnique({
        where: { refreshTokenHash: tokenService.hashRefreshToken(rotatedRawToken) },
      });

      // Successor expiration must be capped by family expiration, NOT 7 days
      expect(successorSession.expiresAt.getTime()).toBeLessThanOrEqual(
        twoDaysFromNow.getTime() + 1000
      );
      expect(successorSession.expiresAt.getTime()).toBeGreaterThan(
        twoDaysFromNow.getTime() - 5000
      );
    });
  });

  // =========================================================================
  // Group E: Replay Detection & Rollback Trap Verification
  // =========================================================================
  describe('Group E: Replay Detection & Rollback Trap Verification', () => {
    it('8. detects token replay after grace window (>3s), commits family revocation to DB, and invalidates family', async () => {
      const login = await loginHelper();

      // Legitimate first rotation
      const rotateRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(rotateRes.status).toBe(200);
      const cookies = rotateRes.headers['set-cookie'];
      const successorCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
      const match = successorCookie.match(new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`));
      const successorRawToken = match[1];

      // Simulate time passing beyond 3-second grace window (set revokedAt to 10s ago)
      const predecessorHash = tokenService.hashRefreshToken(login.rawRefreshToken);
      await prisma.session.update({
        where: { refreshTokenHash: predecessorHash },
        data: { revokedAt: new Date(Date.now() - 10000) },
      });

      // Replay attempt using already consumed predecessor token!
      const replayRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web');

      expect(replayRes.status).toBe(401);
      expect(replayRes.body.success).toBe(false);
      expect(replayRes.body.error.code).toBe('SESSION_REVOKED_REPLAY_DETECTED');

      // VERIFY ROLLBACK TRAP DEFENSE: The transaction must have committed the family revocation!
      const predecessorSession = await prisma.session.findUnique({
        where: { refreshTokenHash: predecessorHash },
      });
      const familyInDb = await prisma.sessionFamily.findUnique({
        where: { id: predecessorSession.familyId },
      });
      expect(familyInDb.revokedAt).not.toBeNull();

      // Subsequent refresh attempt using the successor token must now FAIL because family is dead!
      const successorRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${successorRawToken}`)
        .set('X-TaskFlow-Client', 'web');

      expect(successorRes.status).toBe(401);
      expect(successorRes.body.success).toBe(false);
      expect(successorRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');
    });
  });

  // =========================================================================
  // Group F: CSRF, Origin & Rate Limiting
  // =========================================================================
  describe('Group F: CSRF, Origin & Rate Limiting', () => {
    it('9. rejects refresh when refresh cookie is missing (HTTP 401 MISSING_REFRESH_TOKEN)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('X-TaskFlow-Client', 'web');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_REFRESH_TOKEN');
    });

    it('10. rejects refresh when custom CSRF header X-TaskFlow-Client: web is missing (HTTP 400 MISSING_REQUIRED_HEADER)', async () => {
      const login = await loginHelper();

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
    });

    it('11. rejects refresh from an untrusted Origin (HTTP 403 FORBIDDEN_ORIGIN)', async () => {
      const login = await loginHelper();

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', login.cookieHeader)
        .set('X-TaskFlow-Client', 'web')
        .set('Origin', 'https://malicious-attacker-domain.com');

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
    });

    it('12. enforces rate limiting when refresh threshold is exceeded (HTTP 429 RATE_LIMIT_EXCEEDED)', async () => {
      process.env.TEST_RATE_LIMIT = 'true';

      // Refresh limiter limit is 30 requests per 15 minutes.
      // Dispatch 31 requests without cookie to test rate limit quickly.
      const requests = Array.from({ length: 30 }, () =>
        request(app).post('/api/v1/auth/refresh').set('X-TaskFlow-Client', 'web')
      );

      await Promise.all(requests);

      // The 31st request must trigger 429
      const blockedRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('X-TaskFlow-Client', 'web');

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.success).toBe(false);
      expect(blockedRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    });
  });
});
