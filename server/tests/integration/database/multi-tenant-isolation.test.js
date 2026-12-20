import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { WorkspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { ProjectRepository } from '../../../src/modules/projects/project.repository.js';
import { TaskRepository } from '../../../src/modules/tasks/task.repository.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: Strict Multi-Tenant Database Isolation', () => {
  const prisma = getTestPrisma();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const projectRepo = new ProjectRepository(prisma);
  const taskRepo = new TaskRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let userA;
  let userB;
  let wsA;
  let wsB;
  let projA;
  let _projB;
  let taskA;

  beforeEach(async () => {
    await cleanTestDatabase();

    // Tenant A setup
    userA = await userRepo.createUser({
      email: 'alice@tenant-a.com',
      displayName: 'Alice A',
    });
    wsA = await workspaceRepo.createWorkspace({
      name: 'Tenant A Workspace',
      slug: 'tenant-a',
      creatorId: userA.id,
    });
    projA = await projectRepo.createProject({
      workspaceId: wsA.id,
      name: 'Project in Tenant A',
      key: 'PRJA',
      creatorId: userA.id,
    });
    taskA = await taskRepo.createTask({
      workspaceId: wsA.id,
      projectId: projA.id,
      title: 'Confidential Task in Tenant A',
      reporterId: userA.id,
    });

    // Tenant B setup (Completely separate tenant)
    userB = await userRepo.createUser({
      email: 'bob@tenant-b.com',
      displayName: 'Bob B',
    });
    wsB = await workspaceRepo.createWorkspace({
      name: 'Tenant B Workspace',
      slug: 'tenant-b',
      creatorId: userB.id,
    });
    _projB = await projectRepo.createProject({
      workspaceId: wsB.id,
      name: 'Project in Tenant B',
      key: 'PRJB',
      creatorId: userB.id,
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should reject cross-workspace project reference when creating a task (wsB task -> wsA project)', async () => {
    // Deliberate cross-workspace corruption attempt:
    // Create a task tagged as workspace B, but pointing to workspace A's project
    await expect(
      prisma.task.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          projectId: projA.id, // Tenant A project!
          taskNumber: 1,
          key: 'PRJA-1',
          title: 'Cross-tenant rogue task',
          reporterId: userB.id,
        },
      })
    ).rejects.toThrow();
  });

  it('2. should reject cross-workspace task comments (wsB comment -> wsA task)', async () => {
    // Deliberate cross-workspace corruption attempt:
    // Author from Tenant B attempts to comment on Tenant A's task using wsB ID
    await expect(
      prisma.taskComment.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          taskId: taskA.id, // Tenant A task!
          authorId: userB.id,
          content: 'I should not be able to comment across tenants',
        },
      })
    ).rejects.toThrow();
  });

  it('3. should reject cross-workspace subtask creation (wsB subtask -> wsA task)', async () => {
    // Deliberate cross-workspace corruption attempt:
    await expect(
      prisma.subtask.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          taskId: taskA.id, // Tenant A task!
          title: 'Illegitimate subtask',
        },
      })
    ).rejects.toThrow();
  });

  it('4. should reject cross-workspace task assignee attachment (wsB assignee -> wsA task)', async () => {
    // Deliberate cross-workspace corruption attempt:
    await expect(
      prisma.taskAssignee.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          taskId: taskA.id, // Tenant A task!
          userId: userB.id,
        },
      })
    ).rejects.toThrow();
  });

  it('5. should reject assigning a user to a task if user is NOT a member of that workspace', async () => {
    // userB is ONLY a member of wsB.
    // Attempting to assign userB to taskA (which is in wsA) with workspaceId: wsA.id
    // MUST FAIL because TaskAssignee references WorkspaceMember(workspaceId, userId)
    await expect(
      prisma.taskAssignee.create({
        data: {
          workspaceId: wsA.id,
          taskId: taskA.id,
          userId: userB.id, // Not a member of wsA!
        },
      })
    ).rejects.toThrow();
  });

  it('6. should reject cross-workspace attachment upload (wsB attachment -> wsA task)', async () => {
    await expect(
      prisma.attachment.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          taskId: taskA.id, // Tenant A task!
          uploaderId: userB.id,
          storageKey: 'malicious/storage/key/123',
          fileName: 'confidential.pdf',
          fileSize: 1024,
          mimeType: 'application/pdf',
        },
      })
    ).rejects.toThrow();
  });

  it('7. should reject cross-workspace project membership (wsB membership -> wsA project)', async () => {
    // userB attempts to join wsA's project using wsB workspaceId
    await expect(
      prisma.projectMember.create({
        data: {
          workspaceId: wsB.id, // Tenant B
          projectId: projA.id, // Tenant A project!
          userId: userB.id,
          role: 'CONTRIBUTOR',
        },
      })
    ).rejects.toThrow();
  });

  it('8. should reject project membership for user who is not a member of the containing workspace', async () => {
    // userB is not a member of wsA.
    // Attempting to add userB to projA with workspaceId: wsA.id
    // MUST FAIL because ProjectMember references WorkspaceMember(workspaceId, userId)
    await expect(
      prisma.projectMember.create({
        data: {
          workspaceId: wsA.id,
          projectId: projA.id,
          userId: userB.id, // Not a member of wsA!
          role: 'CONTRIBUTOR',
        },
      })
    ).rejects.toThrow();
  });
});
