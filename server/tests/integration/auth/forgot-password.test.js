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
import { emailService } from '../../../src/modules/auth/email.service.js';

describe('Integration: Password Reset Request (POST /api/v1/auth/forgot-password)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'StrongPassword123!';
  let activeUser;
  let deactivatedUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    emailService.clearSentEmails();
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);

    activeUser = await userRepository.createUser({
      email: 'active.user@example.com',
      displayName: 'Active User',
      passwordHash,
      isActive: true,
    });

    deactivatedUser = await userRepository.createUser({
      email: 'deactivated.user@example.com',
      displayName: 'Deactivated User',
      passwordHash,
      isActive: false,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    emailService.clearSentEmails();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. returns HTTP 200 with generic message, creates token in DB, and dispatches reset email for active user', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'active.user@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'If an active account exists for that email address, password reset instructions have been sent.'
    );

    // Verify token was stored in database
    const dbTokens = await prisma.passwordResetToken.findMany({
      where: { userId: activeUser.id },
    });
    expect(dbTokens.length).toBe(1);
    expect(dbTokens[0].tokenHash).toHaveLength(64); // SHA-256 hex
    expect(dbTokens[0].usedAt).toBeNull();
    expect(new Date(dbTokens[0].expiresAt).getTime()).toBeGreaterThan(Date.now());

    // Verify post-commit ephemeral email dispatch
    const sentEmails = emailService.getSentEmails();
    expect(sentEmails.length).toBe(1);
    expect(sentEmails[0].to).toBe('active.user@example.com');
    expect(sentEmails[0].subject).toBe('Reset your TaskFlow password');
    expect(sentEmails[0].metadata.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sentEmails[0].metadata.resetLink).toContain(
      `/reset-password#token=${sentEmails[0].metadata.rawToken}`
    );
  });

  it('2. anti-enumeration: returns identical HTTP 200 for non-existent email without DB writes or email dispatch', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nonexistent.ghost@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'If an active account exists for that email address, password reset instructions have been sent.'
    );

    // Verify no tokens in DB
    const allTokens = await prisma.passwordResetToken.findMany();
    expect(allTokens.length).toBe(0);

    // Verify no emails dispatched
    expect(emailService.getSentEmails().length).toBe(0);
  });

  it('3. anti-enumeration: returns identical HTTP 200 for deactivated account without DB writes or email dispatch', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'deactivated.user@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'If an active account exists for that email address, password reset instructions have been sent.'
    );

    // Verify no tokens created for deactivated user
    const dbTokens = await prisma.passwordResetToken.findMany({
      where: { userId: deactivatedUser.id },
    });
    expect(dbTokens.length).toBe(0);

    // Verify no emails dispatched
    expect(emailService.getSentEmails().length).toBe(0);
  });

  it('4. supersession: requesting a subsequent reset invalidates any prior unconsumed tokens', async () => {
    // First request
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'active.user@example.com' });

    const tokensAfterFirst = await prisma.passwordResetToken.findMany({
      where: { userId: activeUser.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(tokensAfterFirst.length).toBe(1);
    expect(tokensAfterFirst[0].usedAt).toBeNull();
    const firstTokenId = tokensAfterFirst[0].id;

    // Second request
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'active.user@example.com' });

    const tokensAfterSecond = await prisma.passwordResetToken.findMany({
      where: { userId: activeUser.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(tokensAfterSecond.length).toBe(2);

    // Prior token must now be marked used/invalidated
    const oldToken = tokensAfterSecond.find(t => t.id === firstTokenId);
    expect(oldToken.usedAt).not.toBeNull();

    // New token is active and unconsumed
    const newToken = tokensAfterSecond.find(t => t.id !== firstTokenId);
    expect(newToken.usedAt).toBeNull();

    // 2 emails dispatched in total
    expect(emailService.getSentEmails().length).toBe(2);
  });

  it('5. handles case variations and whitespace padding in email address', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: '   ACTIVE.USER@EXAMPLE.COM   ' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const dbTokens = await prisma.passwordResetToken.findMany({
      where: { userId: activeUser.id },
    });
    expect(dbTokens.length).toBe(1);
    expect(emailService.getSentEmails().length).toBe(1);
  });

  it('6. rejects invalid or empty email format with HTTP 400 VALIDATION_ERROR', async () => {
    const res1 = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'not-an-email' });

    expect(res1.status).toBe(400);
    expect(res1.body.success).toBe(false);
    expect(res1.body.error.code).toBe('VALIDATION_ERROR');

    const res2 = await request(app).post('/api/v1/auth/forgot-password').send({});

    expect(res2.status).toBe(400);
    expect(res2.body.success).toBe(false);
    expect(res2.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('7. blocks request from untrusted origin (HTTP 403 FORBIDDEN)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Origin', 'https://malicious-attacker-site.com')
      .send({ email: 'active.user@example.com' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('8. enforces rate limiting when request threshold is exceeded (HTTP 429)', async () => {
    process.env.TEST_RATE_LIMIT = 'true';

    // Make 5 requests (within limit)
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: `rate.limit.${i}@example.com` });
      expect(res.status).toBe(200);
    }

    // 6th request triggers rate limiter
    const throttledRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'rate.limit.overflow@example.com' });

    expect(throttledRes.status).toBe(429);
    expect(throttledRes.body.success).toBe(false);
    expect(throttledRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('9. post-commit email dispatch transport failure fails open, returns HTTP 200, and preserves token in DB', async () => {
    // Spy on emailService.sendPasswordResetEmail to reject with transport failure
    const mailSpy = vi
      .spyOn(emailService, 'sendPasswordResetEmail')
      .mockRejectedValueOnce(new Error('SMTP connection timed out: ECONNRESET'));

    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'active.user@example.com' });

    // Client receives generic HTTP 200 success without error leak
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.message).toBe(
      'If an active account exists for that email address, password reset instructions have been sent.'
    );

    // Token was nonetheless created and committed to the database
    const dbTokens = await prisma.passwordResetToken.findMany({
      where: { userId: activeUser.id },
    });
    expect(dbTokens.length).toBe(1);
    expect(dbTokens[0].usedAt).toBeNull();

    mailSpy.mockRestore();
  });
});
