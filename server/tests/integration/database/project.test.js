import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { WorkspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { ProjectRepository } from '../../../src/modules/projects/project.repository.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: Project Architecture & Constraints', () => {
  const prisma = getTestPrisma();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const projectRepo = new ProjectRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let userA;
  let userB;
  let userExternal;
  let ws1;
  let ws2;

  beforeEach(async () => {
    await cleanTestDatabase();

    userA = await userRepo.createUser({
      email: 'user.a@example.com',
      displayName: 'User A',
    });
    userB = await userRepo.createUser({
      email: 'user.b@example.com',
      displayName: 'User B',
    });
    userExternal = await userRepo.createUser({
      email: 'external@example.com',
      displayName: 'External User',
    });

    ws1 = await workspaceRepo.createWorkspace({
      name: 'Workspace One',
      slug: 'ws-one',
      creatorId: userA.id,
    });
    // Add userB to ws1
    await workspaceRepo.addMember({
      workspaceId: ws1.id,
      userId: userB.id,
      role: 'MEMBER',
    });

    ws2 = await workspaceRepo.createWorkspace({
      name: 'Workspace Two',
      slug: 'ws-two',
      creatorId: userExternal.id,
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should enforce uniqueness of project keys within a workspace, not globally', async () => {
    // Project with key 'APP' in ws1
    const p1 = await projectRepo.createProject({
      workspaceId: ws1.id,
      name: 'App Platform',
      key: 'APP',
      creatorId: userA.id,
    });
    expect(p1.key).toBe('APP');

    // Duplicate key 'APP' in same workspace ws1 must fail
    await expect(
      projectRepo.createProject({
        workspaceId: ws1.id,
        name: 'Another App',
        key: 'APP',
        creatorId: userA.id,
      })
    ).rejects.toThrow();

    // Same key 'APP' in different workspace ws2 MUST SUCCEED
    const p2 = await projectRepo.createProject({
      workspaceId: ws2.id,
      name: 'App in WS2',
      key: 'APP',
      creatorId: userExternal.id,
    });
    expect(p2.key).toBe('APP');
    expect(p2.workspaceId).toBe(ws2.id);
  });

  it('2. should prevent duplicate project memberships for the same user in a project', async () => {
    const proj = await projectRepo.createProject({
      workspaceId: ws1.id,
      name: 'Backend API',
      key: 'API',
      creatorId: userA.id,
    });

    // Add userB to project
    await projectRepo.addMember({
      workspaceId: ws1.id,
      projectId: proj.id,
      userId: userB.id,
      role: 'CONTRIBUTOR',
    });

    // Attempting to add userB again to the same project must fail
    await expect(
      projectRepo.addMember({
        workspaceId: ws1.id,
        projectId: proj.id,
        userId: userB.id,
        role: 'VIEWER',
      })
    ).rejects.toThrow();
  });

  it('3. should reject project membership for a user who is not a member of the containing workspace', async () => {
    const proj = await projectRepo.createProject({
      workspaceId: ws1.id,
      name: 'Secure Core',
      key: 'SEC',
      creatorId: userA.id,
    });

    // userExternal belongs to ws2, NOT ws1
    // Attempting to add userExternal to ws1's project MUST FAIL via composite FK constraint
    await expect(
      projectRepo.addMember({
        workspaceId: ws1.id,
        projectId: proj.id,
        userId: userExternal.id,
        role: 'CONTRIBUTOR',
      })
    ).rejects.toThrow();
  });

  it('4. should atomically increment task sequence without race conditions', async () => {
    const proj = await projectRepo.createProject({
      workspaceId: ws1.id,
      name: 'Concurrent Project',
      key: 'CONC',
      creatorId: userA.id,
    });

    // Run 5 parallel sequence increments
    const sequencePromises = Array.from({ length: 5 }, () =>
      projectRepo.getNextTaskSequence(proj.id)
    );

    const results = await Promise.all(sequencePromises);
    const sorted = [...results].sort((a, b) => a - b);

    // Must be sequential 1, 2, 3, 4, 5
    expect(sorted).toEqual([1, 2, 3, 4, 5]);

    // Check project model reflects taskSequence = 5
    const updated = await projectRepo.findById(ws1.id, proj.id);
    expect(updated.taskSequence).toBe(5);
  });
});
