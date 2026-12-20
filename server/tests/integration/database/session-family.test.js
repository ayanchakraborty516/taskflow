import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: SessionFamily Relational Integrity & Lifecycle', () => {
  const prisma = getTestPrisma();
  let user;

  beforeEach(async () => {
    await cleanTestDatabase();

    user = await userRepository.createUser({
      email: 'family.test@example.com',
      displayName: 'Family User',
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. creates SessionFamily with absolute expiration and associates child Sessions', async () => {
    const familyExpiresAt = new Date(Date.now() + 30 * 86400000);
    const family = await prisma.sessionFamily.create({
      data: {
        userId: user.id,
        expiresAt: familyExpiresAt,
      },
    });

    expect(family.id).toBeDefined();
    expect(family.userId).toBe(user.id);
    expect(family.revokedAt).toBeNull();

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'hash_for_session_1',
        familyId: family.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });

    expect(session.id).toBeDefined();
    expect(session.familyId).toBe(family.id);

    // Query family with sessions
    const familyWithSessions = await prisma.sessionFamily.findUnique({
      where: { id: family.id },
      include: { sessions: true },
    });

    expect(familyWithSessions.sessions.length).toBe(1);
    expect(familyWithSessions.sessions[0].id).toBe(session.id);
  });

  it('2. cascade deletes child sessions when SessionFamily is deleted', async () => {
    const family = await prisma.sessionFamily.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 30 * 86400000),
      },
    });

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'hash_for_session_cascade',
        familyId: family.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });

    // Delete the family
    await prisma.sessionFamily.delete({ where: { id: family.id } });

    // Session should be cascade deleted
    const foundSession = await prisma.session.findUnique({
      where: { id: session.id },
    });
    expect(foundSession).toBeNull();
  });

  it('3. cascade deletes session families and sessions when user is deleted', async () => {
    const family = await prisma.sessionFamily.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 30 * 86400000),
      },
    });

    await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'hash_for_user_cascade',
        familyId: family.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });

    // Delete user
    await prisma.user.delete({ where: { id: user.id } });

    const families = await prisma.sessionFamily.findMany({ where: { userId: user.id } });
    const sessions = await prisma.session.findMany({ where: { userId: user.id } });

    expect(families.length).toBe(0);
    expect(sessions.length).toBe(0);
  });

  it('4. atomically revokes session family and all child sessions on revokeSessionFamily', async () => {
    const family = await prisma.sessionFamily.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 30 * 86400000),
      },
    });

    const session1 = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'hash_revocation_1',
        familyId: family.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });

    const session2 = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'hash_revocation_2',
        familyId: family.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });

    expect(session1.id).toBeDefined();
    expect(session2.id).toBeDefined();

    // Call revokeSessionFamily
    await userRepository.revokeSessionFamily(family.id);

    const updatedFamily = await prisma.sessionFamily.findUnique({
      where: { id: family.id },
    });
    const updatedSessions = await prisma.session.findMany({
      where: { familyId: family.id },
    });

    expect(updatedFamily.revokedAt).not.toBeNull();
    expect(updatedSessions.length).toBe(2);
    expect(updatedSessions[0].revokedAt).not.toBeNull();
    expect(updatedSessions[1].revokedAt).not.toBeNull();
  });

  it("5. enforces database-level composite foreign key: rejects Session referencing a different user's SessionFamily", async () => {
    // Create second user
    const otherUser = await userRepository.createUser({
      email: 'other.user@example.com',
      displayName: 'Other User',
    });

    // Create session family belonging to user 1
    const user1Family = await prisma.sessionFamily.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 30 * 86400000),
      },
    });

    // Attempt to insert a Session for otherUser referencing user1Family.id
    // Must be rejected by the composite foreign key constraint sessions_family_id_user_id_fkey
    await expect(
      prisma.session.create({
        data: {
          userId: otherUser.id, // Mismatched userId!
          refreshTokenHash: 'hash_mismatched_ownership',
          familyId: user1Family.id,
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
      })
    ).rejects.toThrow();
  });
});
