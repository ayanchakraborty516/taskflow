import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import argon2 from '@node-rs/argon2';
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

describe('Integration: Stale Login vs. Concurrent Password Reset/Change Race Guard', () => {
  const prisma = getTestPrisma();
  const initialPassword = 'InitialPassword123!';
  const updatedPassword = 'NewSecretPassword456!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    emailService.clearSentEmails();
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(initialPassword);
    testUser = await userRepository.createUser({
      email: 'race.guard.user@example.com',
      displayName: 'Race Guard User',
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

  // Scenario 1: Legacy hash login succeeds and upgrades password hash
  it('1. legacy Argon2 hash (needsRehash=true) valid login upgrades hash in DB and creates session', async () => {
    const legacyHash = await argon2.hash(initialPassword, {
      algorithm: argon2.Algorithm.Argon2id,
      memoryCost: 16384,
      timeCost: 2,
      parallelism: 1,
    });

    await prisma.user.update({
      where: { id: testUser.id },
      data: { passwordHash: legacyHash },
    });

    expect(passwordService.needsRehash(legacyHash)).toBe(true);

    const loginRes = await authService.login({
      email: testUser.email,
      password: initialPassword,
    });

    expect(loginRes.accessToken).toBeDefined();

    const updatedUser = await prisma.user.findUnique({
      where: { id: testUser.id },
    });

    expect(updatedUser.passwordHash).not.toBe(legacyHash);
    expect(passwordService.needsRehash(updatedUser.passwordHash)).toBe(false);

    const isMatch = await passwordService.verifyPassword(
      updatedUser.passwordHash,
      initialPassword
    );
    expect(isMatch).toBe(true);

    const sessions = await prisma.session.findMany({
      where: { userId: testUser.id },
    });
    expect(sessions.length).toBe(1);
  });

  // Scenario 2: Two simultaneous legacy-hash logins: one succeeds with rehash, one receives safe stale-state rejection and retries cleanly
  it('2. two simultaneous legacy-hash logins: one succeeds with rehash, one receives safe stale rejection and retries', async () => {
    const legacyHash = await argon2.hash(initialPassword, {
      algorithm: argon2.Algorithm.Argon2id,
      memoryCost: 16384,
      timeCost: 2,
      parallelism: 1,
    });

    await prisma.user.update({
      where: { id: testUser.id },
      data: { passwordHash: legacyHash },
    });

    // Execute two simultaneous logins with the legacy hash
    const results = await Promise.allSettled([
      authService.login({
        email: testUser.email,
        password: initialPassword,
      }),
      authService.login({
        email: testUser.email,
        password: initialPassword,
      }),
    ]);

    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected');

    // Strict Invariant: Exactly one login acquires row lock first, upgrades hash, and succeeds
    expect(fulfilled.length).toBe(1);
    expect(fulfilled[0].value.accessToken).toBeDefined();

    // The other login sees the updated snapshot under row lock and receives safe stale-state rejection (401)
    expect(rejected.length).toBe(1);
    expect(rejected[0].reason).toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });

    // The rejected client retries against the freshly upgraded hash and succeeds cleanly
    const retryRes = await authService.login({
      email: testUser.email,
      password: initialPassword,
    });
    expect(retryRes.accessToken).toBeDefined();

    const updatedUser = await prisma.user.findUnique({
      where: { id: testUser.id },
    });
    expect(passwordService.needsRehash(updatedUser.passwordHash)).toBe(false);

    // Both successfully established sessions (1 from first winner + 1 from retry)
    const sessions = await prisma.session.findMany({
      where: { userId: testUser.id },
    });
    expect(sessions.length).toBe(2);
  });

  // Scenario 3: Login verification completes. Reset commits the SAME password. Login must reject stale credential state.
  it('3. login verification completes, reset commits SAME password: login rejects stale credential state and creates no session', async () => {
    const originalVerifyCredentials = authService.verifyCredentials.bind(authService);
    const verifySpy = vi
      .spyOn(authService, 'verifyCredentials')
      .mockImplementationOnce(async (email, password) => {
        const result = await originalVerifyCredentials(email, password);
        // Concurrently simulate password reset committing the SAME password before login acquires row lock
        const resetSamePasswordHash = await passwordService.hashPassword(initialPassword);
        await prisma.user.update({
          where: { id: testUser.id },
          data: { passwordHash: resetSamePasswordHash },
        });
        // Invalidate prior sessions as a real reset does
        await prisma.sessionFamily.updateMany({
          where: { userId: testUser.id },
          data: { revokedAt: new Date() },
        });
        return result;
      });

    await expect(
      authService.login({
        email: testUser.email,
        password: initialPassword,
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });

    verifySpy.mockRestore();

    // Verify no new sessions were created for this stale login
    const sessionCount = await prisma.session.count({
      where: { userId: testUser.id },
    });
    expect(sessionCount).toBe(0);
  });

  // Scenario 4: Login verification completes. Reset commits a DIFFERENT password. Login rejects; no session created.
  it('4. login verification completes, reset commits DIFFERENT password: login rejects and creates no session', async () => {
    const originalVerifyCredentials = authService.verifyCredentials.bind(authService);
    const verifySpy = vi
      .spyOn(authService, 'verifyCredentials')
      .mockImplementationOnce(async (email, password) => {
        const result = await originalVerifyCredentials(email, password);
        // Concurrently mutate the password hash in DB before transaction acquires lock
        const newHash = await passwordService.hashPassword(updatedPassword);
        await prisma.user.update({
          where: { id: testUser.id },
          data: { passwordHash: newHash },
        });
        return result;
      });

    await expect(
      authService.login({
        email: testUser.email,
        password: initialPassword,
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });

    verifySpy.mockRestore();

    const sessionCount = await prisma.session.count({
      where: { userId: testUser.id },
    });
    expect(sessionCount).toBe(0);

    const familyCount = await prisma.sessionFamily.count({
      where: { userId: testUser.id },
    });
    expect(familyCount).toBe(0);

    // Verify reset password remained intact
    const dbUser = await prisma.user.findUnique({ where: { id: testUser.id } });
    const matchesNew = await passwordService.verifyPassword(
      dbUser.passwordHash,
      updatedPassword
    );
    expect(matchesNew).toBe(true);
  });

  // Scenario 5: Login verification completes. Change-password commits. Login rejects.
  it('5. login verification completes, change-password commits: login rejects and creates no session', async () => {
    const originalVerifyCredentials = authService.verifyCredentials.bind(authService);
    const verifySpy = vi
      .spyOn(authService, 'verifyCredentials')
      .mockImplementationOnce(async (email, password) => {
        const result = await originalVerifyCredentials(email, password);
        // Concurrently execute authenticated password change before login acquires row lock
        await authService.changePassword({
          userId: testUser.id,
          currentPassword: initialPassword,
          newPassword: updatedPassword,
        });
        return result;
      });

    await expect(
      authService.login({
        email: testUser.email,
        password: initialPassword,
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });

    verifySpy.mockRestore();

    // Verify no sessions created from the stale login attempt
    const sessions = await prisma.session.findMany({
      where: { userId: testUser.id },
    });
    expect(sessions.length).toBe(0);

    // Verify password in DB is updatedPassword
    const dbUser = await prisma.user.findUnique({ where: { id: testUser.id } });
    const matchesUpdated = await passwordService.verifyPassword(
      dbUser.passwordHash,
      updatedPassword
    );
    expect(matchesUpdated).toBe(true);
  });

  // Scenario 6: Rehash and reset compete. Password reset must never be overwritten.
  it('6. rehash and reset compete: password reset must never be overwritten by stale rehash', async () => {
    const legacyHash = await argon2.hash(initialPassword, {
      algorithm: argon2.Algorithm.Argon2id,
      memoryCost: 16384,
      timeCost: 2,
      parallelism: 1,
    });

    await prisma.user.update({
      where: { id: testUser.id },
      data: { passwordHash: legacyHash },
    });

    const originalVerifyCredentials = authService.verifyCredentials.bind(authService);
    const verifySpy = vi
      .spyOn(authService, 'verifyCredentials')
      .mockImplementationOnce(async (email, password) => {
        const result = await originalVerifyCredentials(email, password);
        // Concurrently reset password before login acquires row lock
        const resetHash = await passwordService.hashPassword(updatedPassword);
        await prisma.user.update({
          where: { id: testUser.id },
          data: { passwordHash: resetHash },
        });
        return result;
      });

    await expect(
      authService.login({
        email: testUser.email,
        password: initialPassword,
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });

    verifySpy.mockRestore();

    // Verify reset password was not overwritten by stale legacy rehash
    const dbUser = await prisma.user.findUnique({ where: { id: testUser.id } });
    const matchesReset = await passwordService.verifyPassword(
      dbUser.passwordHash,
      updatedPassword
    );
    expect(matchesReset).toBe(true);

    const matchesOld = await passwordService.verifyPassword(
      dbUser.passwordHash,
      initialPassword
    );
    expect(matchesOld).toBe(false);

    const sessionCount = await prisma.session.count({
      where: { userId: testUser.id },
    });
    expect(sessionCount).toBe(0);
  });

  // Scenario 7: Refresh and logout-all race: no usable successor after committed family revocation.
  it('7. refresh and logout-all race: no usable successor after committed family revocation', async () => {
    const login = await authService.login({
      email: testUser.email,
      password: initialPassword,
    });

    // Concurrently fire refresh and logout-all
    const [refreshRes, logoutAllRes] = await Promise.allSettled([
      authService.rotateRefreshToken({ rawRefreshToken: login.rawRefreshToken }),
      authService.logoutAll({ userId: testUser.id }),
    ]);

    expect(logoutAllRes.status).toBe('fulfilled');

    // Regardless of whether refresh arrived before or after logout-all,
    // all families for the user must now be revoked in PostgreSQL.
    const activeFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUser.id, revokedAt: null },
    });
    expect(activeFamilies.length).toBe(0);

    // If refresh returned a successor before logout-all acquired lock,
    // that successor must also have been revoked by logout-all.
    if (refreshRes.status === 'fulfilled') {
      const successorToken = refreshRes.value.rawRefreshToken;
      await expect(
        authService.rotateRefreshToken({ rawRefreshToken: successorToken })
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'SESSION_FAMILY_REVOKED',
      });
    }

    // Refreshing with original token must also fail
    await expect(
      authService.rotateRefreshToken({ rawRefreshToken: login.rawRefreshToken })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'SESSION_FAMILY_REVOKED',
    });
  });

  // Scenario 8: Refresh and password reset race: old credentials cannot establish a usable session after reset.
  it('8. refresh and password reset race: old credentials cannot establish a usable session after reset', async () => {
    const login = await authService.login({
      email: testUser.email,
      password: initialPassword,
    });

    // Request a reset token
    await authService.requestPasswordReset({ email: testUser.email });
    const sentEmails = emailService.getSentEmails();
    const rawResetToken = sentEmails[sentEmails.length - 1].metadata.rawToken;

    // Concurrently fire refresh and password reset
    const [refreshRes, resetRes] = await Promise.allSettled([
      authService.rotateRefreshToken({ rawRefreshToken: login.rawRefreshToken }),
      authService.resetPassword({
        token: rawResetToken,
        password: updatedPassword,
      }),
    ]);

    expect(resetRes.status).toBe('fulfilled');

    // All prior session families must be revoked in PostgreSQL
    const activeFamilies = await prisma.sessionFamily.findMany({
      where: { userId: testUser.id, revokedAt: null },
    });
    expect(activeFamilies.length).toBe(0);

    // If refresh issued a successor, it must be revoked and unusable
    if (refreshRes.status === 'fulfilled') {
      const successorToken = refreshRes.value.rawRefreshToken;
      await expect(
        authService.rotateRefreshToken({ rawRefreshToken: successorToken })
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'SESSION_FAMILY_REVOKED',
      });
    }

    // Original token cannot refresh
    await expect(
      authService.rotateRefreshToken({ rawRefreshToken: login.rawRefreshToken })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'SESSION_FAMILY_REVOKED',
    });

    // User can now log in with the new password
    const newLogin = await authService.login({
      email: testUser.email,
      password: updatedPassword,
    });
    expect(newLogin.accessToken).toBeDefined();
  });

  // Scenario 9: changePassword detects concurrent mutation inside transaction lock and throws HTTP 409
  it('9. changePassword detects concurrent mutation inside transaction lock and throws HTTP 409 CONCURRENT_CREDENTIAL_MUTATION', async () => {
    const oldUser = await prisma.user.findUnique({
      where: { id: testUser.id },
    });
    const oldHash = oldUser.passwordHash;

    // Mutate the user's password in the database
    const concurrentHash = await passwordService.hashPassword('ConcurrentPassword999!');
    await prisma.user.update({
      where: { id: testUser.id },
      data: { passwordHash: concurrentHash },
    });

    // Simulate pre-transaction findById having read the old hash right before concurrent change committed
    const spy = vi.spyOn(authService.userRepo, 'findById').mockResolvedValueOnce({
      id: testUser.id,
      passwordHash: oldHash,
      isActive: true,
    });

    await expect(async () => {
      await authService.changePassword({
        userId: testUser.id,
        currentPassword: initialPassword,
        newPassword: 'AttemptedNewPassword123!',
      });
    }).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONCURRENT_CREDENTIAL_MUTATION',
    });

    spy.mockRestore();
  });
});
