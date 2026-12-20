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
import { authService } from '../../../src/modules/auth/auth.service.js';
import { emailService } from '../../../src/modules/auth/email.service.js';
import { REFRESH_COOKIE_NAME } from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Password Reset Execution (POST /api/v1/auth/reset-password)', () => {
  const prisma = getTestPrisma();
  const initialPassword = 'InitialPassword123!';
  const newPassword = 'BrandNewPassword456!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    emailService.clearSentEmails();
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(initialPassword);
    testUser = await userRepository.createUser({
      email: 'reset.target@example.com',
      displayName: 'Reset Target User',
      passwordHash,
      isActive: true,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    emailService.clearSentEmails();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const generateResetTokenForUser = async user => {
    await request(app).post('/api/v1/auth/forgot-password').send({ email: user.email });

    const sentEmails = emailService.getSentEmails();
    const lastEmail = sentEmails[sentEmails.length - 1];
    return lastEmail.metadata.rawToken;
  };

  const loginHelper = async (email, password) => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });

    const cookies = res.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie?.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )?.[1];

    return {
      status: res.status,
      body: res.body,
      accessToken: res.body.data?.accessToken,
      rawRefreshToken,
      cookieHeader: rawRefreshToken ? `${REFRESH_COOKIE_NAME}=${rawRefreshToken}` : null,
    };
  };

  it('1. successfully resets password, marks token consumed, and revokes all active sessions', async () => {
    // User logs in to establish an active session before reset
    const loginBefore = await loginHelper(testUser.email, initialPassword);
    expect(loginBefore.status).toBe(200);

    const token = await generateResetTokenForUser(testUser);
    expect(token).toBeDefined();

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token,
      password: newPassword,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'Your password has been successfully reset. Please log in with your new password.'
    );

    // Verify token marked used
    const tokenHash = authService.hashPasswordResetToken(token);
    const dbToken = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });
    expect(dbToken.usedAt).not.toBeNull();

    // Verify user can log in with new password
    const loginWithNew = await loginHelper(testUser.email, newPassword);
    expect(loginWithNew.status).toBe(200);

    // Verify login with old password is rejected
    const loginWithOld = await loginHelper(testUser.email, initialPassword);
    expect(loginWithOld.status).toBe(401);
    expect(loginWithOld.body.error.code).toBe('INVALID_CREDENTIALS');

    // Verify prior session family is revoked
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', loginBefore.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(refreshRes.status).toBe(401);
    expect(refreshRes.body.error.code).toBe('SESSION_FAMILY_REVOKED');
  });

  it('2. single-use token defense: rejects reused token with HTTP 400 INVALID_OR_EXPIRED_TOKEN', async () => {
    const token = await generateResetTokenForUser(testUser);

    // First use succeeds
    const firstRes = await request(app).post('/api/v1/auth/reset-password').send({
      token,
      password: newPassword,
    });
    expect(firstRes.status).toBe(200);

    // Second use with identical token is rejected
    const secondRes = await request(app).post('/api/v1/auth/reset-password').send({
      token,
      password: 'AnotherPassword789!',
    });
    expect(secondRes.status).toBe(400);
    expect(secondRes.body.success).toBe(false);
    expect(secondRes.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('3. rejects expired reset token with HTTP 400 INVALID_OR_EXPIRED_TOKEN', async () => {
    const rawToken = authService.generatePasswordResetToken();
    const tokenHash = authService.hashPasswordResetToken(rawToken);

    // Insert expired token into DB directly
    await prisma.passwordResetToken.create({
      data: {
        userId: testUser.id,
        tokenHash,
        expiresAt: new Date(Date.now() - 60 * 1000), // 1 minute in the past
      },
    });

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token: rawToken,
      password: newPassword,
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('4. rejects non-existent reset token with HTTP 400 INVALID_OR_EXPIRED_TOKEN', async () => {
    const fakeToken = authService.generatePasswordResetToken();

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token: fakeToken,
      password: newPassword,
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('5. rejects malformed reset tokens with HTTP 400 VALIDATION_ERROR', async () => {
    const resShort = await request(app).post('/api/v1/auth/reset-password').send({
      token: 'too-short',
      password: newPassword,
    });
    expect(resShort.status).toBe(400);
    expect(resShort.body.error.code).toBe('VALIDATION_ERROR');

    const resInvalidChars = await request(app).post('/api/v1/auth/reset-password').send({
      token: 'invalid*characters*not*base64url*43*chars!!',
      password: newPassword,
    });
    expect(resInvalidChars.status).toBe(400);
    expect(resInvalidChars.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('6. rejects passwords shorter than minimum length with HTTP 400 VALIDATION_ERROR', async () => {
    const token = await generateResetTokenForUser(testUser);

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token,
      password: 'short',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('7. handles concurrent reset requests with same token: exactly 1 succeeds, 1 rejected', async () => {
    const token = await generateResetTokenForUser(testUser);

    // Execute 2 concurrent reset attempts with the exact same token
    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/auth/reset-password').send({
        token,
        password: 'PasswordChoiceA1!',
      }),
      request(app).post('/api/v1/auth/reset-password').send({
        token,
        password: 'PasswordChoiceB2!',
      }),
    ]);

    const statuses = [res1.status, res2.status];
    expect(statuses).toContain(200);
    expect(statuses).toContain(400);

    const successfulRes = res1.status === 200 ? res1 : res2;
    const failedRes = res1.status === 400 ? res1 : res2;

    expect(successfulRes.body.success).toBe(true);
    expect(failedRes.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('8. blocks reset request from untrusted origin (HTTP 403 FORBIDDEN)', async () => {
    const token = await generateResetTokenForUser(testUser);

    const res = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Origin', 'https://attacker.site.org')
      .send({
        token,
        password: newPassword,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('9. rejects token expired at database-clock boundary (expires_at <= clock_timestamp())', async () => {
    const rawToken = authService.generatePasswordResetToken();
    const tokenHash = authService.hashPasswordResetToken(rawToken);

    // Insert token with expires_at set in the past via database clock
    await prisma.$executeRaw`
      INSERT INTO "password_reset_tokens" ("id", "user_id", "token_hash", "expires_at", "created_at")
      VALUES (gen_random_uuid(), ${testUser.id}::uuid, ${tokenHash}, clock_timestamp() - INTERVAL '1 millisecond', clock_timestamp())
    `;

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token: rawToken,
      password: newPassword,
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    // Verify user password hash was not modified
    const dbUser = await prisma.user.findUnique({ where: { id: testUser.id } });
    const matchesOld = await passwordService.verifyPassword(
      dbUser.passwordHash,
      initialPassword
    );
    expect(matchesOld).toBe(true);
  });

  it('10. accepts token nearing expiration but still valid according to database clock', async () => {
    const rawToken = authService.generatePasswordResetToken();
    const tokenHash = authService.hashPasswordResetToken(rawToken);

    // Insert token valid for 30 seconds into the future via database clock
    await prisma.$executeRaw`
      INSERT INTO "password_reset_tokens" ("id", "user_id", "token_hash", "expires_at", "created_at")
      VALUES (gen_random_uuid(), ${testUser.id}::uuid, ${tokenHash}, clock_timestamp() + INTERVAL '30 seconds', clock_timestamp())
    `;

    const res = await request(app).post('/api/v1/auth/reset-password').send({
      token: rawToken,
      password: newPassword,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'Your password has been successfully reset. Please log in with your new password.'
    );

    // Verify user password hash was updated
    const dbUser = await prisma.user.findUnique({ where: { id: testUser.id } });
    const matchesNew = await passwordService.verifyPassword(
      dbUser.passwordHash,
      newPassword
    );
    expect(matchesNew).toBe(true);
  });
});
