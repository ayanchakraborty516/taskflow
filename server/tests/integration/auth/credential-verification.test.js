import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import argon2 from '@node-rs/argon2';
import { authService } from '../../../src/modules/auth/auth.service.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';

describe('Integration: Credential Verification and Repository Hardening', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. successfully verifies valid credentials and returns public user DTO', async () => {
    const rawPassword = 'ValidPassword123!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    const user = await userRepository.createUser({
      email: 'verified.user@example.com',
      displayName: 'Verified User',
      passwordHash,
    });

    const result = await authService.verifyCredentials(
      'verified.user@example.com',
      rawPassword
    );

    expect(result).toBeDefined();
    expect(result.needsRehash).toBe(false);
    expect(result.user).toBeDefined();
    expect(result.user.id).toBe(user.id);
    expect(result.user.email).toBe('verified.user@example.com');
    expect(result.user.displayName).toBe('Verified User');

    // Security check: public DTO must never include sensitive fields
    expect(result.user.passwordHash).toBeUndefined();
    expect(result.user.deactivatedAt).toBeUndefined();
  });

  it('2. verifies credentials with case-insensitive and whitespace-padded email', async () => {
    const rawPassword = 'SecurePassword456!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    await userRepository.createUser({
      email: 'case.insensitive@example.com',
      displayName: 'Case Insensitive User',
      passwordHash,
    });

    // Verification with uppercase email and padding
    const result = await authService.verifyCredentials(
      '  CASE.INSENSITIVE@EXAMPLE.COM  ',
      rawPassword
    );

    expect(result.user.email).toBe('case.insensitive@example.com');
  });

  it('3. rejects incorrect password with generic 401 error', async () => {
    const rawPassword = 'CorrectPassword123!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    await userRepository.createUser({
      email: 'auth.fail@example.com',
      displayName: 'Auth Fail User',
      passwordHash,
    });

    await expect(
      authService.verifyCredentials('auth.fail@example.com', 'IncorrectPassword!')
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });
  });

  it('4. rejects unknown email with identical 401 error (timing-safe enumeration defense)', async () => {
    await expect(
      authService.verifyCredentials('nonexistent@example.com', 'AnyPassword123!')
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });
  });

  it('5. rejects deactivated accounts with 403 Forbidden', async () => {
    const rawPassword = 'PasswordForDeactivated!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    const user = await userRepository.createUser({
      email: 'deactivated@example.com',
      displayName: 'Deactivated User',
      passwordHash,
    });

    // Deactivate user
    await userRepository.deactivateUser(user.id);

    await expect(
      authService.verifyCredentials('deactivated@example.com', rawPassword)
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_DEACTIVATED',
      message: 'Account has been deactivated. Please contact support.',
    });
  });

  it('6. atomically revokes all active sessions when user is deactivated', async () => {
    const user = await userRepository.createUser({
      email: 'sessions.deactivate@example.com',
      displayName: 'Sessions Deactivate User',
    });

    // Create multiple active sessions
    const session1 = await userRepository.createSession({
      userId: user.id,
      refreshTokenHash: 'session_hash_1',
      familyId: '11111111-1111-1111-1111-111111111111',
      expiresAt: new Date(Date.now() + 86400000),
    });

    const session2 = await userRepository.createSession({
      userId: user.id,
      refreshTokenHash: 'session_hash_2',
      familyId: '22222222-2222-2222-2222-222222222222',
      expiresAt: new Date(Date.now() + 86400000),
    });

    expect(session1.id).toBeDefined();
    expect(session2.id).toBeDefined();

    // Deactivate user
    const deactivated = await userRepository.deactivateUser(user.id);
    expect(deactivated.id).toBe(user.id);

    // Verify user table state
    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(dbUser.isActive).toBe(false);
    expect(dbUser.deactivatedAt).not.toBeNull();

    // Verify all active sessions were revoked
    const updatedSessions = await prisma.session.findMany({
      where: { userId: user.id },
    });

    expect(updatedSessions.length).toBe(2);
    expect(updatedSessions[0].revokedAt).not.toBeNull();
    expect(updatedSessions[1].revokedAt).not.toBeNull();
  });

  it('7. ensures public user repository methods never leak passwordHash', async () => {
    const rawPassword = 'SecretPassword123!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    const user = await userRepository.createUser({
      email: 'projection.test@example.com',
      displayName: 'Projection User',
      passwordHash,
    });

    // findById
    const byId = await userRepository.findById(user.id);
    expect(byId.passwordHash).toBeUndefined();

    // findByEmail
    const byEmail = await userRepository.findByEmail('projection.test@example.com');
    expect(byEmail.passwordHash).toBeUndefined();

    // findAuthUserByEmail (internal only) does include passwordHash
    const authUser = await userRepository.findAuthUserByEmail(
      'projection.test@example.com'
    );
    expect(authUser.passwordHash).toBeDefined();
    expect(authUser.passwordHash).toBe(passwordHash);
  });

  it('8. enforces mass-assignment protection on userRepository.updateUser', async () => {
    const rawPassword = 'OriginalPassword123!';
    const passwordHash = await passwordService.hashPassword(rawPassword);

    const user = await userRepository.createUser({
      email: 'mass.assignment@example.com',
      displayName: 'Original Name',
      passwordHash,
    });

    // Attempt to illegally modify passwordHash, isActive, and deactivatedAt via updateUser
    await userRepository.updateUser(user.id, {
      displayName: 'Updated Name',
      passwordHash: 'injected_malicious_hash',
      isActive: false,
      deactivatedAt: new Date(),
      role: 'SUPERADMIN',
    });

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    // displayName should be updated
    expect(dbUser.displayName).toBe('Updated Name');
    // Security fields MUST NOT be modified
    expect(dbUser.passwordHash).toBe(passwordHash);
    expect(dbUser.isActive).toBe(true);
    expect(dbUser.deactivatedAt).toBeNull();
  });

  it('9. detects when an older password hash needs rehash', async () => {
    const rawPassword = 'LegacyPassword123!';
    // Hash with legacy timeCost = 1
    const legacyHash = await argon2.hash(rawPassword, {
      algorithm: argon2.Algorithm.Argon2id,
      memoryCost: 19456,
      timeCost: 1, // Different timeCost
      parallelism: 1,
      outputLen: 32,
    });

    await userRepository.createUser({
      email: 'legacy.hash@example.com',
      displayName: 'Legacy Hash User',
      passwordHash: legacyHash,
    });

    const result = await authService.verifyCredentials(
      'legacy.hash@example.com',
      rawPassword
    );

    expect(result.needsRehash).toBe(true);
    expect(result.user.email).toBe('legacy.hash@example.com');
  });
});
