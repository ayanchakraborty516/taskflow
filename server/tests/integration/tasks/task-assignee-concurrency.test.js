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
import { taskRepository } from '../../../src/modules/tasks/task.repository.js';

describe('Integration: Task Assignee Concurrency & Race Integrity (Phase 5.3B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let leadUser1;
  let leadUser2;

  let ownerToken;
  let lead1Token;
  let lead2Token;

  let workspace;
  let project;
  let task;

  const loginHelper = async email => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: testPassword });
    if (res.status !== 200) {
      throw new Error(`Login failed for ${email}`);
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
    leadUser1 = await userRepository.createUser({
      email: 'lead1@example.com',
      displayName: 'Lead One',
      passwordHash,
    });
    leadUser2 = await userRepository.createUser({
      email: 'lead2@example.com',
      displayName: 'Lead Two',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    lead1Token = await loginHelper(leadUser1.email);
    lead2Token = await loginHelper(leadUser2.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Concurrency Workspace',
      slug: 'conc-assign-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: leadUser1.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: leadUser2.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'High Concurrency Project',
      key: 'HCP',
      creatorId: ownerUser.id,
    });

    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: leadUser1.id,
      role: 'LEAD',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: leadUser2.id,
      role: 'LEAD',
    });

    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      taskNumber: 1,
      key: 'HCP-1',
      title: 'Concurrency Benchmark Task',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('guarantees exactly one winner in concurrent duplicate assignment race (10 parallel requests)', async () => {
    const passwordHash = await passwordService.hashPassword(testPassword);
    const targetUser = await userRepository.createUser({
      email: 'target@example.com',
      displayName: 'Target Candidate',
      passwordHash,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: targetUser.id,
      role: 'MEMBER',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: targetUser.id,
      role: 'CONTRIBUTOR',
    });

    const CONCURRENCY = 10;
    const promises = Array.from({ length: CONCURRENCY }).map(() =>
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: targetUser.id })
    );

    const results = await Promise.all(promises);

    const successCount = results.filter(r => r.status === 201).length;
    const conflictCount = results.filter(
      r => r.status === 409 && r.body.error?.code === 'TASK_ASSIGNEE_EXISTS'
    ).length;
    const errorCount = results.filter(r => r.status !== 201 && r.status !== 409).length;

    expect(successCount).toBe(1);
    expect(conflictCount).toBe(CONCURRENCY - 1);
    expect(errorCount).toBe(0);

    // Verify database state: exactly 1 assignee record
    const assigneesInDb = await prisma.taskAssignee.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
      },
    });
    expect(assigneesInDb).toHaveLength(1);
    expect(assigneesInDb[0].userId).toBe(targetUser.id);

    // Verify exactly 1 ASSIGNED activity record
    const activities = await prisma.taskActivity.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'ASSIGNED',
      },
    });
    expect(activities).toHaveLength(1);
  });

  it('allows concurrent assignment of 10 distinct users without collision or deadlocks', async () => {
    const passwordHash = await passwordService.hashPassword(testPassword);
    const count = 10;
    const users = [];

    for (let i = 0; i < count; i++) {
      const u = await userRepository.createUser({
        email: `worker-${i}@example.com`,
        displayName: `Worker ${i}`,
        passwordHash,
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: u.id,
        role: 'MEMBER',
      });
      await projectRepository.addMember({
        workspaceId: workspace.id,
        projectId: project.id,
        userId: u.id,
        role: 'CONTRIBUTOR',
      });
      users.push(u);
    }

    // Concurrently assign all 10 users to the same task
    const promises = users.map(u =>
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: u.id })
    );

    const results = await Promise.all(promises);

    for (const res of results) {
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    }

    const assigneesInDb = await prisma.taskAssignee.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
      },
    });
    expect(assigneesInDb).toHaveLength(count);

    const activities = await prisma.taskActivity.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'ASSIGNED',
      },
    });
    expect(activities).toHaveLength(count);
  });

  it('prevents cyclic deadlock on bidirectional cross-assignment between two leads', async () => {
    // Lead 1 assigns Lead 2, while Lead 2 assigns Lead 1
    // Sorted lock ordering on workspace_members and project_members guarantees no 40P01 deadlocks!
    const [res1, res2] = await Promise.all([
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: leadUser2.id }),
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${lead2Token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: leadUser1.id }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const assigneesInDb = await prisma.taskAssignee.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
      },
    });
    expect(assigneesInDb).toHaveLength(2);
  });

  it('maintains integrity during race between project member removal and task assignment', async () => {
    const passwordHash = await passwordService.hashPassword(testPassword);
    const candidateUser = await userRepository.createUser({
      email: 'cand-race@example.com',
      displayName: 'Race Candidate',
      passwordHash,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: candidateUser.id,
      role: 'MEMBER',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: candidateUser.id,
      role: 'CONTRIBUTOR',
    });

    // Launch concurrent member removal and task assignment
    const [removalRes, assignmentRes] = await Promise.all([
      request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/members/${candidateUser.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: candidateUser.id }),
    ]);

    // Removal must always succeed
    expect(removalRes.status).toBe(200);

    // Assignment either succeeded before removal (201) or failed because member was removed (400)
    expect([201, 400]).toContain(assignmentRes.status);

    // In ALL cases, after both transactions settle, candidateUser MUST NOT be assigned to task!
    const assigneesInDb = await prisma.taskAssignee.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        userId: candidateUser.id,
      },
    });
    expect(assigneesInDb).toHaveLength(0);
  });

  it('maintains integrity during race between workspace member removal and task assignment', async () => {
    const passwordHash = await passwordService.hashPassword(testPassword);
    const candidateWsUser = await userRepository.createUser({
      email: 'cand-ws-race@example.com',
      displayName: 'Workspace Race Candidate',
      passwordHash,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: candidateWsUser.id,
      role: 'MEMBER',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: candidateWsUser.id,
      role: 'CONTRIBUTOR',
    });

    // Launch concurrent workspace member removal and task assignment
    const [removalRes, assignmentRes] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${candidateWsUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: candidateWsUser.id }),
    ]);

    expect(removalRes.status).toBe(200);
    expect([201, 400]).toContain(assignmentRes.status);

    // Zero orphan assignments in DB
    const assigneesInDb = await prisma.taskAssignee.findMany({
      where: {
        workspaceId: workspace.id,
        userId: candidateWsUser.id,
      },
    });
    expect(assigneesInDb).toHaveLength(0);
  });
});
