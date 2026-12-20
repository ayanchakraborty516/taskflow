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
import { workspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { projectRepository } from '../../../src/modules/projects/project.repository.js';

describe('Integration: Phase 5.2B.1 Cross-Module Concurrency & Security Acceptance', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let memberUser1;
  let memberUser2;
  let memberUser3;

  let ownerToken;
  let adminToken;
  let member1Token;
  let member2Token;

  let workspace;
  let project1;
  let project2;

  const loginHelper = async (email, password = testPassword) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    if (res.status !== 200) {
      throw new Error(`Login failed for ${email}: ${JSON.stringify(res.body)}`);
    }
    return res.body.data.accessToken;
  };

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);

    ownerUser = await userRepository.createUser({
      email: 'owner@example.com',
      displayName: 'Alice Owner',
      passwordHash,
    });

    adminUser = await userRepository.createUser({
      email: 'admin@example.com',
      displayName: 'Bob Admin',
      passwordHash,
    });

    memberUser1 = await userRepository.createUser({
      email: 'member1@example.com',
      displayName: 'Charlie Member 1',
      passwordHash,
    });

    memberUser2 = await userRepository.createUser({
      email: 'member2@example.com',
      displayName: 'Diana Member 2',
      passwordHash,
    });

    memberUser3 = await userRepository.createUser({
      email: 'member3@example.com',
      displayName: 'Evan Member 3',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    member1Token = await loginHelper(memberUser1.email);
    member2Token = await loginHelper(memberUser2.email);

    // Setup Workspace
    workspace = await workspaceRepository.createWorkspace({
      name: 'Concurrency Workspace',
      slug: 'concurrency-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: adminUser.id,
      role: 'ADMIN',
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberUser1.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberUser2.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberUser3.id,
      role: 'MEMBER',
    });

    // Create Project 1 with memberUser1 as LEAD
    project1 = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Project One',
      key: 'PONE',
      creatorId: memberUser1.id,
    });

    // Add memberUser2 as CONTRIBUTOR in Project 1
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project1.id,
      userId: memberUser2.id,
      role: 'CONTRIBUTOR',
    });

    // Create Project 2 with adminUser as LEAD
    project2 = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Project Two',
      key: 'PTWO',
      creatorId: adminUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // SCENARIO A: Workspace user removal while their project role is being updated
  // =========================================================================
  it('A. Workspace user removal while their project role is being updated', async () => {
    const [resRemoveWs, resUpdateRole] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser2.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' }),
    ]);

    // Either:
    // 1. Remove wins: remove is 200, role update gets 404 (MEMBER_NOT_FOUND)
    // 2. Role update wins: role update is 200, then remove succeeds (200) and deletes the project member
    if (resRemoveWs.status === 200 && resUpdateRole.status === 200) {
      // Both committed sequentially
    } else {
      expect([resRemoveWs.status, resUpdateRole.status]).toContain(200);
      expect([resRemoveWs.status, resUpdateRole.status]).toContain(404);
    }

    // Crucial: Final PostgreSQL state has memberUser2 removed from workspace and project
    const inWs = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId: memberUser2.id },
      },
    });
    expect(inWs).toBeNull();

    const inProj = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project1.id, userId: memberUser2.id } },
    });
    expect(inProj).toBeNull();
  });

  // =========================================================================
  // SCENARIO B: Workspace owner demotes a user while that user adds a project member
  // =========================================================================
  it('B. Workspace owner demotes a user while that user adds a project member', async () => {
    // Admin user attempts to add memberUser3 as project member, while Owner demotes Admin to VIEWER
    const [resDemote, resAddProjMember] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${adminUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'VIEWER' }),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: memberUser3.id, role: 'CONTRIBUTOR' }),
    ]);

    expect(resDemote.status).toBe(200);
    // If demotion commits first: adminUser is now VIEWER and not a project member, so anti-enumeration guard returns 404 PROJECT_NOT_FOUND
    // If add member commits first: adminUser was still ADMIN at transaction lock time, so add member succeeds (201) before demotion
    expect([201, 404]).toContain(resAddProjMember.status);
    if (resAddProjMember.status === 404) {
      expect(resAddProjMember.body.error.code).toBe('PROJECT_NOT_FOUND');
    }

    // Verify admin is now VIEWER in DB
    const adminInWs = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: adminUser.id } },
    });
    expect(adminInWs.role).toBe('VIEWER');
  });

  // =========================================================================
  // SCENARIO C: Workspace member removal while another transaction creates a project for the same user
  // =========================================================================
  it('C. Workspace member removal while another transaction creates a project for the same user', async () => {
    const [resRemove, resCreateProj] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser3.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects`)
        .set('Authorization', `Bearer ${member2Token}`) // member2 creates project for member3? No, user creates for themselves
        .set('x-taskflow-client', 'web')
        .send({ name: 'Member 2 Project', key: 'M2P' }),
    ]);

    expect(resRemove.status).toBe(200);
    expect(resCreateProj.status).toBe(201);
  });

  it('C2. Workspace member removal while THAT SAME USER attempts to create a project', async () => {
    const member3Token = await loginHelper(memberUser3.email);

    const [resRemove, resCreateProj] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser3.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects`)
        .set('Authorization', `Bearer ${member3Token}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Member 3 New Project', key: 'M3NEW' }),
    ]);

    // Either:
    // 1. Remove wins: user is removed (200), project creation fails with 404 (WORKSPACE_NOT_FOUND)
    // 2. Project creation wins: project is created (201), then remove executes (200) and deletes member3 from workspace and their new project
    expect(resRemove.status).toBe(200);
    expect([201, 404]).toContain(resCreateProj.status);

    // Final state: memberUser3 is NOT in workspace
    const member3InWs = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId: memberUser3.id },
      },
    });
    expect(member3InWs).toBeNull();
  });

  // =========================================================================
  // SCENARIO D: Project archive while another actor adds a project member
  // =========================================================================
  it('D. Project archive while another actor adds a project member', async () => {
    const [resArchive, resAddMember] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ARCHIVED' }),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: memberUser3.id, role: 'CONTRIBUTOR' }),
    ]);

    // Archive is 200
    expect(resArchive.status).toBe(200);
    // If archive commits first, add member fails with 400 PROJECT_ARCHIVED
    // If add member commits first, add member is 201, then archive is 200
    expect([201, 400]).toContain(resAddMember.status);
    if (resAddMember.status === 400) {
      expect(resAddMember.body.error.code).toBe('PROJECT_ARCHIVED');
    }

    // Final project status must be ARCHIVED
    const proj = await prisma.project.findUnique({ where: { id: project1.id } });
    expect(proj.status).toBe('ARCHIVED');
  });

  // =========================================================================
  // SCENARIO E: Project archive while project metadata is being updated
  // =========================================================================
  it('E. Project archive while project metadata is being updated', async () => {
    const [resArchive, resUpdateMeta] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ARCHIVED' }),
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Project One Renamed' }),
    ]);

    expect(resArchive.status).toBe(200);
    expect([200, 400]).toContain(resUpdateMeta.status);
    if (resUpdateMeta.status === 400) {
      expect(resUpdateMeta.body.error.code).toBe('PROJECT_ARCHIVED');
    }

    const proj = await prisma.project.findUnique({ where: { id: project1.id } });
    expect(proj.status).toBe('ARCHIVED');
  });

  // =========================================================================
  // SCENARIO F: Project member removal while another actor updates their role
  // =========================================================================
  it('F. Project member removal while another actor updates their role', async () => {
    const [resRemove, resUpdateRole] = await Promise.all([
      request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' }),
    ]);

    // One succeeds with 200, the other either succeeds (if role update committed first) or gets 404 (if remove committed first)
    if (resRemove.status === 200 && resUpdateRole.status === 200) {
      // Role update succeeded, then remove deleted member
    } else {
      expect(resRemove.status).toBe(200);
      expect(resUpdateRole.status).toBe(404);
      expect(resUpdateRole.body.error.code).toBe('MEMBER_NOT_FOUND');
    }

    // Final state: memberUser2 is NOT a member of project1
    const inProj = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project1.id, userId: memberUser2.id } },
    });
    expect(inProj).toBeNull();
  });

  // =========================================================================
  // SCENARIO G: Project member departure while another transaction promotes them to LEAD
  // =========================================================================
  it('G. Project member departure while another transaction promotes them to LEAD', async () => {
    const [resLeave, resPromote] = await Promise.all([
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${member2Token}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' }),
    ]);

    if (resLeave.status === 200 && resPromote.status === 200) {
      // Promote ran first, then member left
    } else {
      expect(resLeave.status).toBe(200);
      expect(resPromote.status).toBe(404);
      expect(resPromote.body.error.code).toBe('MEMBER_NOT_FOUND');
    }

    // Final state: memberUser2 is no longer in project1
    const inProj = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project1.id, userId: memberUser2.id } },
    });
    expect(inProj).toBeNull();
  });

  // =========================================================================
  // SCENARIO H: Workspace removal of a project's sole LEAD while another admin attempts recovery
  // =========================================================================
  it('H. Workspace removal of a project sole LEAD while another admin attempts administrative recovery', async () => {
    // memberUser1 is the sole LEAD of project1.
    // Owner removes memberUser1 from workspace, while Admin attempts to promote memberUser2 to LEAD
    const [resRemoveLead, resRecover] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser1.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' }),
    ]);

    expect(resRemoveLead.status).toBe(200);
    expect(resRecover.status).toBe(200);

    // Project 1 still exists intact
    const proj = await prisma.project.findUnique({ where: { id: project1.id } });
    expect(proj).not.toBeNull();
    expect(proj.status).toBe('ACTIVE');

    // memberUser2 is now LEAD
    const member2Proj = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project1.id, userId: memberUser2.id } },
    });
    expect(member2Proj.role).toBe('LEAD');

    // memberUser1 is deleted from workspace
    const member1Ws = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId: memberUser1.id },
      },
    });
    expect(member1Ws).toBeNull();
  });

  // =========================================================================
  // SCENARIO I: Two simultaneous project member additions for the same target
  // =========================================================================
  it('I. Two simultaneous project member additions for the same target: exactly 1 succeeds, 1 returns 409', async () => {
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: memberUser3.id, role: 'CONTRIBUTOR' }),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: memberUser3.id, role: 'VIEWER' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const failed = res1.status === 409 ? res1 : res2;
    expect(failed.body.error.code).toBe('PROJECT_MEMBER_EXISTS');

    // DB state: exactly 1 membership created
    const members = await prisma.projectMember.findMany({
      where: { projectId: project1.id, userId: memberUser3.id },
    });
    expect(members.length).toBe(1);
  });

  // =========================================================================
  // SCENARIO J: Concurrent mutations in two separate projects within the same workspace
  // =========================================================================
  it('J. Concurrent mutations in two separate projects within the same workspace execute without blocking each other', async () => {
    // Project 1: Lead updates metadata
    // Project 2: Admin adds memberUser3 as CONTRIBUTOR
    const [resProj1, resProj2] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}`)
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Project 1 Concurrently Updated' }),
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project2.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: memberUser3.id, role: 'CONTRIBUTOR' }),
    ]);

    expect(resProj1.status).toBe(200);
    expect(resProj1.body.data.name).toBe('Project 1 Concurrently Updated');

    expect(resProj2.status).toBe(201);
    expect(resProj2.body.data.userId).toBe(memberUser3.id);

    // Independent projects committed cleanly without interference
    const p1 = await prisma.project.findUnique({ where: { id: project1.id } });
    expect(p1.name).toBe('Project 1 Concurrently Updated');

    const p2Member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: project2.id, userId: memberUser3.id } },
    });
    expect(p2Member).not.toBeNull();
  });

  // =========================================================================
  // SECTION 4 AUDIT: TASK ASSIGNMENT CLEANUP STRICT SCOPING
  // =========================================================================
  describe('Task Assignment Cleanup Audit (removeMemberAndAssignments)', () => {
    it('purges ONLY the target user and target project assignments; preserves other projects and users', async () => {
      // 1. Task in Project 1
      const taskP1 = await prisma.task.create({
        data: {
          workspaceId: workspace.id,
          projectId: project1.id,
          taskNumber: 1,
          key: 'PONE-1',
          title: 'Task in Project 1',
          reporterId: memberUser1.id,
        },
      });

      // 2. Task in Project 2
      const taskP2 = await prisma.task.create({
        data: {
          workspaceId: workspace.id,
          projectId: project2.id,
          taskNumber: 1,
          key: 'PTWO-1',
          title: 'Task in Project 2',
          reporterId: adminUser.id,
        },
      });

      // Assign memberUser2 to Project 2 as well
      await projectRepository.addMember({
        workspaceId: workspace.id,
        projectId: project2.id,
        userId: memberUser2.id,
        role: 'CONTRIBUTOR',
      });

      // Assign memberUser2 to taskP1 and taskP2
      await prisma.taskAssignee.create({
        data: {
          workspaceId: workspace.id,
          taskId: taskP1.id,
          userId: memberUser2.id,
        },
      });
      await prisma.taskAssignee.create({
        data: {
          workspaceId: workspace.id,
          taskId: taskP2.id,
          userId: memberUser2.id,
        },
      });

      // Also assign memberUser1 to taskP1
      await prisma.taskAssignee.create({
        data: {
          workspaceId: workspace.id,
          taskId: taskP1.id,
          userId: memberUser1.id,
        },
      });

      // Execute member removal from Project 1
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);

      // Verify memberUser2 assignment on taskP1 (Project 1) is DELETED
      const p1Assignment = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: taskP1.id, userId: memberUser2.id } },
      });
      expect(p1Assignment).toBeNull();

      // Verify memberUser2 assignment on taskP2 (Project 2) STILL EXISTS
      const p2Assignment = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: taskP2.id, userId: memberUser2.id } },
      });
      expect(p2Assignment).not.toBeNull();

      // Verify memberUser1 assignment on taskP1 (different user) STILL EXISTS
      const user1Assignment = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: taskP1.id, userId: memberUser1.id } },
      });
      expect(user1Assignment).not.toBeNull();

      // Verify memberUser2 is STILL a workspace member
      const wsMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId: memberUser2.id },
        },
      });
      expect(wsMember).not.toBeNull();
    });

    it('strictly preserves assignments in Workspace B when member is removed from Project A in Workspace A', async () => {
      // 1. Setup Workspace B
      const wsB = await workspaceRepository.createWorkspace({
        name: 'Workspace Bravo',
        slug: 'ws-bravo',
        creatorId: ownerUser.id,
      });

      await workspaceRepository.addMember({
        workspaceId: wsB.id,
        userId: memberUser2.id,
        role: 'MEMBER',
      });

      const projB = await projectRepository.createProject({
        workspaceId: wsB.id,
        name: 'Project in B',
        key: 'PROJB',
        creatorId: ownerUser.id,
      });

      await projectRepository.addMember({
        workspaceId: wsB.id,
        projectId: projB.id,
        userId: memberUser2.id,
        role: 'CONTRIBUTOR',
      });

      const taskB = await prisma.task.create({
        data: {
          workspaceId: wsB.id,
          projectId: projB.id,
          taskNumber: 1,
          key: 'PROJB-1',
          title: 'Task in WS B',
          reporterId: ownerUser.id,
        },
      });

      await prisma.taskAssignee.create({
        data: {
          workspaceId: wsB.id,
          taskId: taskB.id,
          userId: memberUser2.id,
        },
      });

      // Also create a task in Project 1 (Workspace A) and assign memberUser2
      const taskA = await prisma.task.create({
        data: {
          workspaceId: workspace.id,
          projectId: project1.id,
          taskNumber: 2,
          key: 'PONE-2',
          title: 'Task in WS A',
          reporterId: memberUser1.id,
        },
      });

      await prisma.taskAssignee.create({
        data: {
          workspaceId: workspace.id,
          taskId: taskA.id,
          userId: memberUser2.id,
        },
      });

      // Remove memberUser2 from Project 1 in Workspace A
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);

      // Workspace A task assignment deleted
      const assignA = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: taskA.id, userId: memberUser2.id } },
      });
      expect(assignA).toBeNull();

      // Workspace B task assignment STRICTLY PRESERVED
      const assignB = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: taskB.id, userId: memberUser2.id } },
      });
      expect(assignB).not.toBeNull();
      expect(assignB.workspaceId).toBe(wsB.id);
    });

    it('rejects missing workspaceId rather than silently broadening query scope', async () => {
      await expect(
        projectRepository.removeMemberAndAssignments(null, project1.id, memberUser2.id)
      ).rejects.toThrow('removeMemberAndAssignments: workspaceId is required');

      await expect(
        projectRepository.removeMemberAndAssignments(
          undefined,
          project1.id,
          memberUser2.id
        )
      ).rejects.toThrow('removeMemberAndAssignments: workspaceId is required');
    });

    it('restores all task assignments and project membership on transaction rollback', async () => {
      const task = await prisma.task.create({
        data: {
          workspaceId: workspace.id,
          projectId: project1.id,
          taskNumber: 3,
          key: 'PONE-3',
          title: 'Rollback Task',
          reporterId: memberUser1.id,
        },
      });

      await prisma.taskAssignee.create({
        data: {
          workspaceId: workspace.id,
          taskId: task.id,
          userId: memberUser2.id,
        },
      });

      // Execute a transaction that deletes member and assignments, then throws
      await expect(
        prisma.$transaction(async tx => {
          await projectRepository.removeMemberAndAssignments(
            workspace.id,
            project1.id,
            memberUser2.id,
            tx
          );
          throw new Error('SIMULATED_TRANSACTION_FAILURE');
        })
      ).rejects.toThrow('SIMULATED_TRANSACTION_FAILURE');

      // Verify assignment was restored / not deleted
      const assignment = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: task.id, userId: memberUser2.id } },
      });
      expect(assignment).not.toBeNull();

      // Verify membership was restored
      const membership = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: { projectId: project1.id, userId: memberUser2.id },
        },
      });
      expect(membership).not.toBeNull();
    });
  });

  // =========================================================================
  // SECTION 5: FUTURE ASSIGNMENT ELIGIBILITY RACE TEST
  // =========================================================================
  describe('Future Assignment Eligibility Race', () => {
    it('serializes member removal and task assignment so assignment to non-project member never commits', async () => {
      // Create a task in Project 1
      const task = await prisma.task.create({
        data: {
          workspaceId: workspace.id,
          projectId: project1.id,
          taskNumber: 10,
          key: 'PONE-10',
          title: 'Eligibility Race Task',
          reporterId: memberUser1.id,
        },
      });

      // Transaction A: Removes memberUser2 from project1 via API
      // Transaction B: Simulates anticipated Phase 5.3B task assignment logic with lock order:
      //   1. Lock projects
      //   2. Lock project_members (verify membership)
      //   3. Insert task_assignees
      const removePromise = request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members/${memberUser2.id}`
        )
        .set('Authorization', `Bearer ${member1Token}`)
        .set('x-taskflow-client', 'web');

      const assignPromise = prisma.$transaction(async tx => {
        // Lock project
        await tx.$queryRaw`
          SELECT id FROM "projects" WHERE id = ${project1.id}::uuid AND "workspace_id" = ${workspace.id}::uuid FOR UPDATE
        `;

        // Lock & check project member
        const pmRows = await tx.$queryRaw`
          SELECT id, role FROM "project_members" WHERE "project_id" = ${project1.id}::uuid AND "user_id" = ${memberUser2.id}::uuid FOR UPDATE
        `;

        if (!pmRows || pmRows.length === 0) {
          throw new Error('NOT_PROJECT_MEMBER');
        }

        // Assign task
        return tx.taskAssignee.create({
          data: {
            workspaceId: workspace.id,
            taskId: task.id,
            userId: memberUser2.id,
          },
        });
      });

      const [resRemove, assignResult] = await Promise.allSettled([
        removePromise,
        assignPromise,
      ]);

      expect(resRemove.status).toBe('fulfilled');
      expect(resRemove.value.status).toBe(200);

      // Either:
      // 1. Remove executed first: assign transaction failed with NOT_PROJECT_MEMBER
      // 2. Assign executed first: assign succeeded, but remove subsequently purged the assignment!
      if (assignResult.status === 'rejected') {
        expect(assignResult.reason.message).toContain('NOT_PROJECT_MEMBER');
      }

      // Final committed DB invariant: memberUser2 MUST NOT be assigned to task!
      const finalAssignment = await prisma.taskAssignee.findUnique({
        where: { taskId_userId: { taskId: task.id, userId: memberUser2.id } },
      });
      expect(finalAssignment).toBeNull();
    });
  });

  // =========================================================================
  // SECTION 7: ARCHIVED PROJECT EDGE CASES
  // =========================================================================
  describe('Archived Project Edge Cases', () => {
    beforeEach(async () => {
      // Archive Project 1
      await prisma.project.update({
        where: { id: project1.id },
        data: { status: 'ARCHIVED' },
      });
    });

    it('rejects voluntary departure (POST /:projectId/leave) on an ARCHIVED project with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${member2Token}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PROJECT_ARCHIVED');

      // Verify membership remains preserved
      const inProj = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: project1.id, userId: memberUser2.id } },
      });
      expect(inProj).not.toBeNull();
    });

    it('allows workspace OWNER/ADMIN to reactivate an ARCHIVED project to ACTIVE', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ACTIVE' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ACTIVE');

      // Member can now leave successfully
      const leaveRes = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${member2Token}`)
        .set('x-taskflow-client', 'web');

      expect(leaveRes.status).toBe(200);
    });

    it('allows authorized users to read project members even when ARCHIVED', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${member2Token}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.members.length).toBeGreaterThanOrEqual(1);
    });
  });
});
