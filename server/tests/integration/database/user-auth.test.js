import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: User and Authentication Data Constraints', () => {
  const prisma = getTestPrisma();
  const userRepo = new UserRepository(prisma);

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should enforce case-insensitive email uniqueness', async () => {
    await userRepo.createUser({
      email: 'alex.smith@example.com',
      displayName: 'Alex Smith',
      passwordHash: 'hash123',
    });

    // Attempting exact duplicate
    await expect(
      userRepo.createUser({
        email: 'alex.smith@example.com',
        displayName: 'Alex Smith Duplicate',
      })
    ).rejects.toThrow();

    // Attempting case-variation duplicate
    await expect(
      userRepo.createUser({
        email: 'ALEX.SMITH@EXAMPLE.COM',
        displayName: 'Alex Smith Caps',
      })
    ).rejects.toThrow();
  });

  it('2. should reject user creation when required fields are missing', async () => {
    // Missing display_name
    await expect(
      prisma.user.create({
        data: {
          email: 'valid@example.com',
          // displayName omitted
        },
      })
    ).rejects.toThrow();

    // Missing email
    await expect(
      prisma.user.create({
        data: {
          displayName: 'Valid Name',
          // email omitted
        },
      })
    ).rejects.toThrow();
  });

  it('3. should enforce unique refresh token hashes and allow session lookup', async () => {
    const user = await userRepo.createUser({
      email: 'session.user@example.com',
      displayName: 'Session User',
    });

    const tokenHash = 'secure_hashed_token_value_abc_123';
    const familyId = '11111111-1111-1111-1111-111111111111';

    const session = await userRepo.createSession({
      userId: user.id,
      refreshTokenHash: tokenHash,
      familyId,
      expiresAt: new Date(Date.now() + 86400000),
      userAgent: 'Mozilla/5.0 Test Agent',
      ipAddress: '127.0.0.1',
    });

    expect(session.id).toBeDefined();
    expect(session.refreshTokenHash).toBe(tokenHash);

    // Duplicate token hash must fail
    await expect(
      userRepo.createSession({
        userId: user.id,
        refreshTokenHash: tokenHash,
        familyId: '22222222-2222-2222-2222-222222222222',
        expiresAt: new Date(Date.now() + 86400000),
      })
    ).rejects.toThrow();
  });

  it('4. should enforce unique password reset token hashes', async () => {
    const user = await userRepo.createUser({
      email: 'reset.user@example.com',
      displayName: 'Reset User',
    });

    const resetHash = 'secure_password_reset_hash_xyz_789';

    await userRepo.createPasswordResetToken({
      userId: user.id,
      tokenHash: resetHash,
      expiresAt: new Date(Date.now() + 3600000),
    });

    // Duplicate reset hash must fail
    await expect(
      userRepo.createPasswordResetToken({
        userId: user.id,
        tokenHash: resetHash,
        expiresAt: new Date(Date.now() + 3600000),
      })
    ).rejects.toThrow();
  });

  it('5. should cascade delete sessions and reset tokens when user is deleted', async () => {
    const user = await userRepo.createUser({
      email: 'cascade.user@example.com',
      displayName: 'Cascade User',
    });

    await userRepo.createSession({
      userId: user.id,
      refreshTokenHash: 'hash_for_cascade_session',
      familyId: '33333333-3333-3333-3333-333333333333',
      expiresAt: new Date(Date.now() + 86400000),
    });

    await userRepo.createPasswordResetToken({
      userId: user.id,
      tokenHash: 'hash_for_cascade_reset',
      expiresAt: new Date(Date.now() + 3600000),
    });

    // Delete the user
    await prisma.user.delete({ where: { id: user.id } });

    // Verify cascaded deletion
    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    const resetTokens = await prisma.passwordResetToken.findMany({
      where: { userId: user.id },
    });

    expect(sessions.length).toBe(0);
    expect(resetTokens.length).toBe(0);
  });
});
