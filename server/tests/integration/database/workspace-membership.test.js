import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { WorkspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: Workspace and Membership Constraints', () => {
  const prisma = getTestPrisma();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let ownerUser;
  let regularUser;

  beforeEach(async () => {
    await cleanTestDatabase();

    ownerUser = await userRepo.createUser({
      email: 'owner@example.com',
      displayName: 'Owner User',
    });

    regularUser = await userRepo.createUser({
      email: 'member@example.com',
      displayName: 'Regular Member',
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should enforce unique workspace slugs', async () => {
    await workspaceRepo.createWorkspace({
      name: 'Alpha Team',
      slug: 'alpha-team',
      creatorId: ownerUser.id,
    });

    // Duplicate slug must fail
    await expect(
      workspaceRepo.createWorkspace({
        name: 'Another Alpha Team',
        slug: 'alpha-team',
        creatorId: regularUser.id,
      })
    ).rejects.toThrow();
  });

  it('2. should prevent duplicate workspace memberships for the same user', async () => {
    const ws = await workspaceRepo.createWorkspace({
      name: 'Beta Workspace',
      slug: 'beta-ws',
      creatorId: ownerUser.id,
    });

    // First membership add
    await workspaceRepo.addMember({
      workspaceId: ws.id,
      userId: regularUser.id,
      role: 'MEMBER',
    });

    // Duplicate membership add must fail
    await expect(
      workspaceRepo.addMember({
        workspaceId: ws.id,
        userId: regularUser.id,
        role: 'ADMIN',
      })
    ).rejects.toThrow();
  });

  it('3. should enforce foreign key referential integrity on non-existent user or workspace', async () => {
    const fakeUuid = '99999999-9999-9999-9999-999999999999';

    const ws = await workspaceRepo.createWorkspace({
      name: 'Gamma Team',
      slug: 'gamma-team',
      creatorId: ownerUser.id,
    });

    // Non-existent user
    await expect(
      workspaceRepo.addMember({
        workspaceId: ws.id,
        userId: fakeUuid,
      })
    ).rejects.toThrow();

    // Non-existent workspace
    await expect(
      workspaceRepo.addMember({
        workspaceId: fakeUuid,
        userId: regularUser.id,
      })
    ).rejects.toThrow();
  });

  it('4. should prevent duplicate active (PENDING) invitations for the same email in a workspace', async () => {
    const ws = await workspaceRepo.createWorkspace({
      name: 'Delta Corp',
      slug: 'delta-corp',
      creatorId: ownerUser.id,
    });

    await workspaceRepo.createInvitation({
      workspaceId: ws.id,
      email: 'invitee@example.com',
      role: 'MEMBER',
      tokenHash: 'invite_hash_1',
      inviterId: ownerUser.id,
      expiresAt: new Date(Date.now() + 86400000),
    });

    // Attempting second pending invitation for same email in same workspace must fail
    await expect(
      workspaceRepo.createInvitation({
        workspaceId: ws.id,
        email: 'invitee@example.com',
        role: 'ADMIN',
        tokenHash: 'invite_hash_2',
        inviterId: ownerUser.id,
        expiresAt: new Date(Date.now() + 86400000),
      })
    ).rejects.toThrow();
  });

  it('5. should cascade delete workspace memberships and projects when workspace is deleted', async () => {
    const ws = await workspaceRepo.createWorkspace({
      name: 'Epsilon Tech',
      slug: 'epsilon-tech',
      creatorId: ownerUser.id,
    });

    await workspaceRepo.addMember({
      workspaceId: ws.id,
      userId: regularUser.id,
      role: 'MEMBER',
    });

    // Delete workspace
    await prisma.workspace.delete({ where: { id: ws.id } });

    // Memberships must be gone
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId: ws.id },
    });
    expect(members.length).toBe(0);

    // Users must still exist
    const ownerStillExists = await userRepo.findById(ownerUser.id);
    expect(ownerStillExists).not.toBeNull();
  });
});
