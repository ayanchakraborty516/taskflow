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

describe('Integration: Multi-User Task Assignment & Assignee Management (Phase 5.3B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser1;
  let contributorUser2;

  let ownerToken;
  let leadToken;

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
    adminUser = await userRepository.createUser({
      email: 'admin@example.com',
      displayName: 'Bob Admin',
      passwordHash,
    });
    leadUser = await userRepository.createUser({
      email: 'lead@example.com',
      displayName: 'Laura Lead',
      passwordHash,
    });
    contributorUser1 = await userRepository.createUser({
      email: 'contributor1@example.com',
      displayName: 'Charlie Dev',
      passwordHash,
    });
    contributorUser2 = await userRepository.createUser({
      email: 'contributor2@example.com',
      displayName: 'Dave QA',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    leadToken = await loginHelper(leadUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'TaskFlow Assignment HQ',
      slug: 'taskflow-assign-hq',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: adminUser.id,
      role: 'ADMIN',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: leadUser.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: contributorUser1.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: contributorUser2.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Mobile Client',
      key: 'MOB',
      creatorId: ownerUser.id,
    });

    // Make Laura LEAD, and Charlie & Dave CONTRIBUTORS
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: leadUser.id,
      role: 'LEAD',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: contributorUser1.id,
      role: 'CONTRIBUTOR',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: contributorUser2.id,
      role: 'CONTRIBUTOR',
    });

    // Create a base task
    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      taskNumber: 1,
      key: 'MOB-1',
      title: 'Implement OAuth Login Flow',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('initially returns an empty assignees list for a new task', async () => {
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([]);
  });

  it('allows Project LEAD to assign an eligible contributor to a task', async () => {
    const res = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.userId).toBe(contributorUser1.id);
    expect(res.body.data.displayName).toBe('Charlie Dev');
    expect(res.body.data.email).toBe('contributor1@example.com');
    expect(res.body.data.assignedAt).toBeDefined();

    // Verify activity record in database
    const activity = await prisma.taskActivity.findFirst({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'ASSIGNED',
      },
    });
    expect(activity).not.toBeNull();
    expect(activity.actorId).toBe(leadUser.id);
    expect(activity.metadata).toEqual({ assignedUserId: contributorUser1.id });
  });

  it('allows Workspace OWNER to assign a contributor and returns proper list projection', async () => {
    const assignRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser2.id });

    expect(assignRes.status).toBe(201);

    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].userId).toBe(contributorUser2.id);
    expect(listRes.body.data[0].displayName).toBe('Dave QA');
  });

  it('allows assigning multiple distinct contributors to the same task', async () => {
    // Assign contributor 1
    await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });

    // Assign contributor 2
    await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser2.id });

    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);
    const assignedIds = listRes.body.data.map(a => a.userId);
    expect(assignedIds).toContain(contributorUser1.id);
    expect(assignedIds).toContain(contributorUser2.id);
  });

  it('returns 409 Conflict when assigning an already assigned user', async () => {
    // First assignment
    const firstRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });
    expect(firstRes.status).toBe(201);

    // Duplicate assignment
    const dupRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.success).toBe(false);
    expect(dupRes.body.error.code).toBe('TASK_ASSIGNEE_EXISTS');
  });

  it('allows unassigning a user from a task and records UNASSIGNED activity', async () => {
    // Assign first
    await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });

    // Unassign
    const unassignRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser1.id}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(unassignRes.status).toBe(200);
    expect(unassignRes.body.success).toBe(true);
    expect(unassignRes.body.data.unassignedUserId).toBe(contributorUser1.id);

    // Verify assignees list is now empty
    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(listRes.body.data).toEqual([]);

    // Verify UNASSIGNED activity in DB
    const unassignedActivity = await prisma.taskActivity.findFirst({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'UNASSIGNED',
      },
    });
    expect(unassignedActivity).not.toBeNull();
    expect(unassignedActivity.actorId).toBe(leadUser.id);
    expect(unassignedActivity.metadata).toEqual({
      unassignedUserId: contributorUser1.id,
    });
  });

  it('returns 404 when unassigning a user who is not assigned', async () => {
    const res = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser1.id}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('TASK_ASSIGNEE_NOT_FOUND');
  });

  it('reflects assignees in getTask detail response', async () => {
    await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id });

    const getRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${leadToken}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.data.assignees).toHaveLength(1);
    expect(getRes.body.data.assignees[0].userId).toBe(contributorUser1.id);
    expect(getRes.body.data.assignees[0].displayName).toBe('Charlie Dev');
  });

  it('validates UUID formats and strict request schemas', async () => {
    // Invalid userId in body
    const invalidBodyRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: 'not-a-uuid' });

    expect(invalidBodyRes.status).toBe(400);
    expect(invalidBodyRes.body.error.code).toBe('VALIDATION_ERROR');

    // Extra unknown property in body (strict check)
    const extraBodyRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: contributorUser1.id, extraField: 'forbidden' });

    expect(extraBodyRes.status).toBe(400);

    // Invalid userId in delete URL param
    const invalidParamRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/invalid-uuid`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(invalidParamRes.status).toBe(400);
  });
});
