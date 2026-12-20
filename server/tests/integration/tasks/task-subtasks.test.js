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

describe('Integration: Subtask Management Backend (Phase 5.3C)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser1;
  let contributorUser2;
  let viewerUser;

  let _ownerToken;
  let leadToken;
  let contributor1Token;
  let viewerToken;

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
    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Eve Viewer',
      passwordHash,
    });

    _ownerToken = await loginHelper(ownerUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributor1Token = await loginHelper(contributorUser1.email);
    viewerToken = await loginHelper(viewerUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Subtask Management HQ',
      slug: 'subtask-mgmt-hq',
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
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: viewerUser.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Checklist Project',
      key: 'CHK',
      creatorId: ownerUser.id,
    });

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
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });

    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      taskNumber: 1,
      key: 'CHK-1',
      title: 'Release Deployment Checklist',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('initially returns an empty subtasks list', async () => {
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([]);
  });

  it('allows Project LEAD to create a subtask with initial position 1000 and records activity', async () => {
    const res = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Verify database migrations' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.title).toBe('Verify database migrations');
    expect(res.body.data.isCompleted).toBe(false);
    expect(res.body.data.position).toBe(1000);
    expect(res.body.data.id).toBeDefined();

    // Verify activity record in DB
    const activity = await prisma.taskActivity.findFirst({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'UPDATED',
      },
    });
    expect(activity).not.toBeNull();
    expect(activity.actorId).toBe(leadUser.id);
    expect(activity.metadata).toEqual({
      field: 'subtasks',
      action: 'SUBTASK_CREATED',
      subtaskId: res.body.data.id,
    });
  });

  it('allows Project CONTRIBUTOR to create subsequent subtasks with spaced positions (2000, 3000)', async () => {
    // Subtask 1
    const res1 = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Step 1' });
    expect(res1.body.data.position).toBe(1000);

    // Subtask 2
    const res2 = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Step 2' });
    expect(res2.body.data.position).toBe(2000);

    // Subtask 3
    const res3 = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Step 3' });
    expect(res3.body.data.position).toBe(3000);

    // List subtasks and verify ordered output
    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${viewerToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(3);
    expect(listRes.body.data[0].title).toBe('Step 1');
    expect(listRes.body.data[1].title).toBe('Step 2');
    expect(listRes.body.data[2].title).toBe('Step 3');
  });

  it('allows any Project CONTRIBUTOR to toggle subtask completion (isCompleted)', async () => {
    // Create subtask
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Run automated smoke tests' });

    const subtaskId = createRes.body.data.id;

    // Contributor toggles completion
    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtaskId}`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ isCompleted: true });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.data.isCompleted).toBe(true);

    // Verify activity record
    const activities = await prisma.taskActivity.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'UPDATED',
      },
    });
    const updateActivity = activities.find(
      a => a.metadata?.action === 'SUBTASK_UPDATED' && a.metadata?.isCompleted === true
    );
    expect(updateActivity).toBeDefined();
    expect(updateActivity.actorId).toBe(contributorUser1.id);
  });

  it('is idempotent when setting isCompleted to its existing value without generating unnecessary writes', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Deploy to Staging' });

    const subtaskId = createRes.body.data.id;

    // First completion: false -> true
    await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtaskId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ isCompleted: true });

    const activitiesBefore = await prisma.taskActivity.count({
      where: { workspaceId: workspace.id, taskId: task.id },
    });

    // Redundant completion: true -> true
    const repeatRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtaskId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ isCompleted: true });

    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.data.isCompleted).toBe(true);

    const activitiesAfter = await prisma.taskActivity.count({
      where: { workspaceId: workspace.id, taskId: task.id },
    });
    // Count remains identical (zero duplicate activities)
    expect(activitiesAfter).toBe(activitiesBefore);
  });

  it('allows Project LEAD or assigned contributor to edit subtask title', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Initial title typo' });

    const subtaskId = createRes.body.data.id;

    // Project LEAD edits title
    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtaskId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Corrected checklist title' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.title).toBe('Corrected checklist title');
  });

  it('allows Project LEAD to delete a subtask and verifies removal', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Temporary task to remove' });

    const subtaskId = createRes.body.data.id;

    // Delete subtask
    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtaskId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.success).toBe(true);
    expect(deleteRes.body.data.removedSubtaskId).toBe(subtaskId);

    // List subtasks and verify it is gone
    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(listRes.body.data).toEqual([]);

    // Verify deletion activity
    const deleteActivity = await prisma.taskActivity.findFirst({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'UPDATED',
        metadata: {
          path: ['action'],
          equals: 'SUBTASK_DELETED',
        },
      },
    });
    expect(deleteActivity).not.toBeNull();
  });

  it('returns 404 SUBTASK_NOT_FOUND when updating or deleting a non-existent subtask', async () => {
    const nonExistentId = '123e4567-e89b-12d3-a456-426614174099';

    const patchRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${nonExistentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ isCompleted: true });

    expect(patchRes.status).toBe(404);
    expect(patchRes.body.error.code).toBe('SUBTASK_NOT_FOUND');

    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${nonExistentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(404);
    expect(deleteRes.body.error.code).toBe('SUBTASK_NOT_FOUND');
  });

  it('validates request bodies and rejects unknown or invalid fields', async () => {
    // Empty title
    const emptyTitleRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: '   ' });

    expect(emptyTitleRes.status).toBe(400);
    expect(emptyTitleRes.body.error.code).toBe('VALIDATION_ERROR');

    // Title exceeding 200 chars
    const longTitleRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'a'.repeat(201) });

    expect(longTitleRes.status).toBe(400);

    // Forbidden client-controlled fields
    const extraFieldRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Valid title', position: 9999 });

    expect(extraFieldRes.status).toBe(400);

    // Empty update body
    const emptyPatchRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/123e4567-e89b-12d3-a456-426614174000`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({});

    expect(emptyPatchRes.status).toBe(400);
  });
});
