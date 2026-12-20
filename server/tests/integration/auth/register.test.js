import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';

describe('Integration: User Registration (POST /api/v1/auth/register)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. successfully registers a new user with secure password hashing and returns public DTO', async () => {
    const registrationPayload = {
      email: 'Jane.Doe@Example.COM',
      displayName: 'Jane Doe',
      password: 'SecurePassword123!',
    };

    const res = await request(app)
      .post('/api/v1/auth/register')
      .send(registrationPayload);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();

    const { user } = res.body.data;
    expect(user).toBeDefined();
    expect(user.id).toBeDefined();
    // Normalized to lowercase
    expect(user.email).toBe('jane.doe@example.com');
    expect(user.displayName).toBe('Jane Doe');
    expect(user.avatarUrl).toBeNull();
    expect(user.createdAt).toBeDefined();

    // Security assertion: DTO must never leak passwordHash or internal security attributes
    expect(user.passwordHash).toBeUndefined();
    expect(user.deactivatedAt).toBeUndefined();

    // Verify raw database record
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
    });

    expect(dbUser).toBeDefined();
    expect(dbUser.email).toBe('jane.doe@example.com');
    expect(dbUser.displayName).toBe('Jane Doe');
    expect(dbUser.passwordHash).toBeDefined();
    expect(dbUser.passwordHash).not.toBe(registrationPayload.password);
    // Verified Argon2id format
    expect(dbUser.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(dbUser.isActive).toBe(true);
    expect(dbUser.deactivatedAt).toBeNull();
  });

  it('2. rejects duplicate registration with exact matching email (HTTP 409)', async () => {
    // Register initial user
    await request(app).post('/api/v1/auth/register').send({
      email: 'alex@example.com',
      displayName: 'Alex First',
      password: 'StrongPassword1!',
    });

    // Attempt duplicate registration
    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'alex@example.com',
      displayName: 'Alex Duplicate',
      password: 'StrongPassword2!',
    });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
    expect(res.body.error.message).toContain('already exists');
  });

  it('3. rejects duplicate registration with case-variation email (HTTP 409)', async () => {
    await request(app).post('/api/v1/auth/register').send({
      email: 'sam.smith@domain.com',
      displayName: 'Sam Lowercase',
      password: 'SecurePassword123!',
    });

    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'SAM.SMITH@DOMAIN.COM',
      displayName: 'Sam Uppercase',
      password: 'SecurePassword456!',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('4. rejects duplicate registration with leading and trailing whitespace email (HTTP 409)', async () => {
    await request(app).post('/api/v1/auth/register').send({
      email: 'whitespace.test@domain.com',
      displayName: 'Test User',
      password: 'SecurePassword123!',
    });

    const res = await request(app).post('/api/v1/auth/register').send({
      email: '   whitespace.test@domain.com   ',
      displayName: 'Test User Trimmed',
      password: 'SecurePassword456!',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('5. rejects invalid registration inputs with descriptive validation errors (HTTP 400)', async () => {
    // Missing all fields
    const resEmpty = await request(app).post('/api/v1/auth/register').send({});
    expect(resEmpty.status).toBe(400);
    expect(resEmpty.body.error.code).toBe('VALIDATION_ERROR');

    // Display name too short (<2 chars)
    const resShortName = await request(app).post('/api/v1/auth/register').send({
      displayName: 'A',
      email: 'valid@example.com',
      password: 'ValidPassword123!',
    });
    expect(resShortName.status).toBe(400);
    expect(resShortName.body.error.code).toBe('VALIDATION_ERROR');
    expect(resShortName.body.error.details.errors.displayName).toBeDefined();

    // Display name too long (>50 chars)
    const resLongName = await request(app)
      .post('/api/v1/auth/register')
      .send({
        displayName: 'A'.repeat(51),
        email: 'valid@example.com',
        password: 'ValidPassword123!',
      });
    expect(resLongName.status).toBe(400);
    expect(resLongName.body.error.details.errors.displayName).toBeDefined();

    // Invalid email syntax
    const resBadEmail = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Valid Name',
      email: 'not-an-email',
      password: 'ValidPassword123!',
    });
    expect(resBadEmail.status).toBe(400);
    expect(resBadEmail.body.error.details.errors.email).toBeDefined();

    // Password too short (<10 chars)
    const resShortPassword = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Valid Name',
      email: 'valid@example.com',
      password: 'short',
    });
    expect(resShortPassword.status).toBe(400);
    expect(resShortPassword.body.error.details.errors.password).toBeDefined();

    // Password too long (>128 chars)
    const resLongPassword = await request(app)
      .post('/api/v1/auth/register')
      .send({
        displayName: 'Valid Name',
        email: 'valid@example.com',
        password: 'P'.repeat(129),
      });
    expect(resLongPassword.status).toBe(400);
    expect(resLongPassword.body.error.details.errors.password).toBeDefined();
  });

  it('6. safely handles race conditions with concurrent duplicate registration', async () => {
    const payload = {
      email: 'race.condition@example.com',
      displayName: 'Race Condition User',
      password: 'SecurePassword123!',
    };

    // Dispatch two simultaneous registration requests
    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/auth/register').send(payload),
      request(app).post('/api/v1/auth/register').send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort();
    // Exactly one should succeed (201) and one should conflict (409)
    expect(statuses).toEqual([201, 409]);

    const conflictResponse = res1.status === 409 ? res1 : res2;
    expect(conflictResponse.body.error.code).toBe('EMAIL_ALREADY_EXISTS');

    // Confirm only one record exists in database
    const usersInDb = await prisma.user.findMany({
      where: { email: payload.email },
    });
    expect(usersInDb.length).toBe(1);
  });

  it('7. enforces rate limiting when registration limit is exceeded (HTTP 429)', async () => {
    process.env.TEST_RATE_LIMIT = 'true';

    try {
      // Send 5 rapid valid requests
      for (let i = 1; i <= 5; i++) {
        await request(app)
          .post('/api/v1/auth/register')
          .send({
            email: `rate.limit.${i}@example.com`,
            displayName: `User ${i}`,
            password: 'SecurePassword123!',
          });
      }

      // The 6th request from the same IP should be blocked by registrationLimiter
      const resBlocked = await request(app).post('/api/v1/auth/register').send({
        email: 'rate.limit.6@example.com',
        displayName: 'User 6',
        password: 'SecurePassword123!',
      });

      expect(resBlocked.status).toBe(429);
      expect(resBlocked.body.success).toBe(false);
      expect(resBlocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(resBlocked.body.error.message).toContain('Too many registration attempts');
    } finally {
      delete process.env.TEST_RATE_LIMIT;
    }
  });
});
