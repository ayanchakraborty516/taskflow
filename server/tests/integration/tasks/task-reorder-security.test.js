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

describe('Integration: Task Reordering Security & Authorization (Phase 5.3D)', () => {
  const _prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser;
  let viewerUser;
  let outsiderWorkspaceUser;
  let foreignWsUser;

  let ownerToken;
  let adminToken;
  let leadToken;
  let contributorToken;
  let viewerToken;
  let outsiderWorkspaceToken;
  let foreignWsToken;

  let workspace;
  let projectA;
  let projectB;
  let taskA1;
  let taskA2;
  let taskB1;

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
    contributorUser = await userRepository.createUser({
      email: 'contributor@example.com',
      displayName: 'Charlie Dev',
      passwordHash,
    });
    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Eve Viewer',
      passwordHash,
    });
    outsiderWorkspaceUser = await userRepository.createUser({
      email: 'outsider@example.com',
      displayName: 'Oscar Outsider',
      passwordHash,
    });
    foreignWsUser = await userRepository.createUser({
      email: 'alien@example.com',
      displayName: 'Zog Alien',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    outsiderWorkspaceToken = await loginHelper(outsiderWorkspaceUser.email);
    foreignWsToken = await loginHelper(foreignWsUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Security Reorder HQ',
      slug: 'sec-reorder-hq',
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
      userId: contributorUser.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: viewerUser.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: outsiderWorkspaceUser.id,
      role: 'MEMBER',
    });

    projectA = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Project Alpha',
      key: 'ALPHA',
      creatorId: ownerUser.id,
    });

    projectB = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Project Beta',
      key: 'BETA',
      creatorId: ownerUser.id,
    });

    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: projectA.id,
      userId: leadUser.id,
      role: 'LEAD',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: projectA.id,
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: projectA.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });

    taskA1 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: projectA.id,
      title: 'Alpha Task 1',
      reporterId: leadUser.id,
      position: 1000,
    });
    taskA2 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: projectA.id,
      title: 'Alpha Task 2',
      reporterId: leadUser.id,
      position: 2000,
    });
    taskB1 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: projectB.id,
      title: 'Beta Task 1',
      reporterId: ownerUser.id,
      position: 1000,
    });
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('allows Workspace OWNER and ADMIN to reorder tasks', async () => {
    const resOwner = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA2.id}/reorder`
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(resOwner.status).toBe(200);

    const resAdmin = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA2.id}/reorder`
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: taskA1.id });

    expect(resAdmin.status).toBe(200);
  });

  it('allows Project CONTRIBUTOR and LEAD to reorder tasks', async () => {
    const resContrib = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA2.id}/reorder`
      )
      .set('Authorization', `Bearer ${contributorToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(resContrib.status).toBe(200);

    const resLead = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA2.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: taskA1.id });

    expect(resLead.status).toBe(200);
  });

  it('forbids Project VIEWER from reordering tasks (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${viewerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('denies non-project workspace member with HTTP 404 PROJECT_NOT_FOUND (anti-enumeration)', async () => {
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${outsiderWorkspaceToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('denies foreign workspace user with HTTP 404 WORKSPACE_NOT_FOUND', async () => {
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${foreignWsToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('rejects cross-project anchor task with HTTP 409 TASK_ORDER_CONFLICT', async () => {
    // Attempt to order taskA1 after taskB1 (which is in Project B)
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: taskB1.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TASK_ORDER_CONFLICT');
  });

  it('rejects self-anchor task with HTTP 400 INVALID_REORDER_ANCHOR', async () => {
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: taskA1.id });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_REORDER_ANCHOR');
  });

  it('rejects anchor task having different status with HTTP 409 TASK_ORDER_CONFLICT', async () => {
    // taskA2 is in TODO. Set taskA1 to IN_PROGRESS.
    await taskRepository.updateTask(workspace.id, projectA.id, taskA1.id, {
      status: 'IN_PROGRESS',
    });

    // Attempt to position taskA2 (status: TODO) after taskA1 (status: IN_PROGRESS) without changing status
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA2.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ targetStatus: 'TODO', afterTaskId: taskA1.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TASK_ORDER_CONFLICT');
  });

  it('rejects reordering when project is ARCHIVED (HTTP 400 PROJECT_ARCHIVED)', async () => {
    await projectRepository.updateStatus(workspace.id, projectA.id, 'ARCHIVED');

    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PROJECT_ARCHIVED');
  });

  it('rejects reordering when project is COMPLETED (HTTP 400 PROJECT_COMPLETED)', async () => {
    await projectRepository.updateStatus(workspace.id, projectA.id, 'COMPLETED');

    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PROJECT_COMPLETED');
  });

  it('rejects mutating request without CSRF header (HTTP 400 MISSING_REQUIRED_HEADER)', async () => {
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${projectA.id}/tasks/${taskA1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      // No x-taskflow-client
      .send({ afterTaskId: null });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
  });
});
