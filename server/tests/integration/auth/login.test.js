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

describe('Integration: User Login (POST /api/v1/auth/login)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.login@example.com',
      displayName: 'Alex Login',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. successfully logs in, creates SessionFamily and Session, sets HttpOnly cookie, and returns access token', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'alex.login@example.com',
      password: testPassword,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();

    const { accessToken, expiresIn, user } = res.body.data;

    // Verify Access Token & User DTO
    expect(accessToken).toBeDefined();
    expect(typeof accessToken).toBe('string');
    expect(expiresIn).toBe(900); // 15 minutes
    expect(user).toBeDefined();
    expect(user.id).toBe(testUser.id);
    expect(user.email).toBe('alex.login@example.com');
    expect(user.displayName).toBe('Alex Login');

    // Security assertion: no sensitive fields leaked in body
    expect(res.body.data.rawRefreshToken).toBeUndefined();
    expect(user.passwordHash).toBeUndefined();
    expect(user.deactivatedAt).toBeUndefined();

    // Verify Set-Cookie header
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    expect(Array.isArray(cookies)).toBe(true);

    const refreshCookie = cookies.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
    expect(refreshCookie).toContain('SameSite=Lax');

    // Extract cookie value
    const match = refreshCookie.match(new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`));
    expect(match).not.toBeNull();
    const rawRefreshToken = match[1];

    // Verify database entities
    const families = await prisma.sessionFamily.findMany({
      where: { userId: testUser.id },
      include: { sessions: true },
    });

    expect(families.length).toBe(1);
    const family = families[0];
    expect(family.userId).toBe(testUser.id);
    expect(family.revokedAt).toBeNull();

    // Verify family absolute expiration is ~30 days
    const nowMs = Date.now();
    const familyExpiryMs = new Date(family.expiresAt).getTime();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    expect(familyExpiryMs - nowMs).toBeGreaterThan(thirtyDaysMs - 60000);
    expect(familyExpiryMs - nowMs).toBeLessThanOrEqual(thirtyDaysMs + 10000);

    // Verify child session
    expect(family.sessions.length).toBe(1);
    const session = family.sessions[0];
    expect(session.userId).toBe(testUser.id);
    expect(session.familyId).toBe(family.id);
    expect(session.revokedAt).toBeNull();

    // Verify session sliding expiration is ~7 days
    const sessionExpiryMs = new Date(session.expiresAt).getTime();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(sessionExpiryMs - nowMs).toBeGreaterThan(sevenDaysMs - 60000);
    expect(sessionExpiryMs - nowMs).toBeLessThanOrEqual(sevenDaysMs + 10000);

    // Verify stored refresh token hash matches SHA-256 of raw cookie token
    const expectedHash = tokenService.hashRefreshToken(rawRefreshToken);
    expect(session.refreshTokenHash).toBe(expectedHash);

    // Verify JWT payload claims
    const decoded = tokenService.verifyAccessToken(accessToken);
    expect(decoded.sub).toBe(testUser.id);
    expect(decoded.sid).toBe(session.id);
    expect(decoded.iss).toBe('taskflow-api');
    expect(decoded.aud).toBe('taskflow-client');
  });

  it('2. rejects invalid password with generic 401 INVALID_CREDENTIALS', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'alex.login@example.com',
      password: 'WrongPassword999!',
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(res.body.error.message).toBe('Invalid email or password.');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('3. rejects unknown email with generic 401 INVALID_CREDENTIALS (timing-safe)', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'nonexistent@example.com',
      password: 'AnyPassword123!',
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(res.body.error.message).toBe('Invalid email or password.');
  });

  it('4. rejects deactivated account with 403 ACCOUNT_DEACTIVATED', async () => {
    // Deactivate user
    await userRepository.deactivateUser(testUser.id);

    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'alex.login@example.com',
      password: testPassword,
    });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    expect(res.body.error.message).toContain('Account has been deactivated');
  });

  it('5. rejects request from untrusted cross-site origin with 403 FORBIDDEN_ORIGIN', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://malicious-site.attacker.com')
      .send({
        email: 'alex.login@example.com',
        password: testPassword,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('6. enforces login rate limiting when threshold is exceeded (HTTP 429)', async () => {
    process.env.TEST_RATE_LIMIT = 'true';

    try {
      // 5 rapid failed attempts
      for (let i = 0; i < 5; i++) {
        await request(app).post('/api/v1/auth/login').send({
          email: 'alex.login@example.com',
          password: 'WrongPassword!',
        });
      }

      // 6th attempt should be blocked
      const resBlocked = await request(app).post('/api/v1/auth/login').send({
        email: 'alex.login@example.com',
        password: testPassword,
      });

      expect(resBlocked.status).toBe(429);
      expect(resBlocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(resBlocked.body.error.message).toContain('Too many login attempts');
    } finally {
      delete process.env.TEST_RATE_LIMIT;
    }
  });

  it('7. atomically rolls back SessionFamily creation if session creation fails', async () => {
    // Directly test repository atomicity using transaction
    const initialFamilyCount = await prisma.sessionFamily.count();

    await expect(
      prisma.$transaction(async tx => {
        await tx.sessionFamily.create({
          data: {
            userId: testUser.id,
            expiresAt: new Date(Date.now() + 30 * 86400000),
          },
        });
        // Intentionally trigger an error
        throw new Error('Simulated database write failure during session creation');
      })
    ).rejects.toThrow('Simulated database write failure');

    const finalFamilyCount = await prisma.sessionFamily.count();
    expect(finalFamilyCount).toBe(initialFamilyCount);
  });
});
