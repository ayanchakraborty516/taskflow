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

describe('Integration: Atomic Task Reordering & Fractional Positioning (Phase 5.3D)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let leadUser;
  let contributorUser;

  let _ownerToken;
  let leadToken;
  let _contributorToken;

  let workspace;
  let project;
  let task1;
  let task2;
  let task3;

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
    leadUser = await userRepository.createUser({
      email: 'lead@example.com',
      displayName: 'Laura Lead',
      passwordHash,
    });
    contributorUser = await userRepository.createUser({
      email: 'contributor@example.com',
      displayName: 'Charlie Contributor',
      passwordHash,
    });

    _ownerToken = await loginHelper(ownerUser.email);
    leadToken = await loginHelper(leadUser.email);
    _contributorToken = await loginHelper(contributorUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Reordering Test HQ',
      slug: 'reorder-hq',
      creatorId: ownerUser.id,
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

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Core Kanban',
      key: 'KAN',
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
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });

    // Create 3 tasks with initial spaced positions (1000, 2000, 3000) in TODO
    task1 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 1: Design Database',
      reporterId: leadUser.id,
      position: 1000,
    });
    task2 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 2: Build API',
      reporterId: leadUser.id,
      position: 2000,
    });
    task3 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 3: Write Tests',
      reporterId: leadUser.id,
      position: 3000,
    });
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('moves task to the very beginning of the column when afterTaskId is null', async () => {
    // Move task3 to top of TODO column (before task1 with position 1000)
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task3.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(task3.id);
    // 1000 / 2 = 500
    expect(res.body.data.position).toBe(500);

    // Verify database row
    const inDb = await taskRepository.findById(workspace.id, project.id, task3.id);
    expect(inDb.position).toBe(500);

    // Verify activity record
    const activities = await taskRepository.listActivities(workspace.id, task3.id);
    expect(activities[0].eventType).toBe('UPDATED');
    expect(activities[0].metadata).toEqual({ fields: ['position'] });
  });

  it('moves task between two existing tasks using midpoint calculation', async () => {
    // Move task3 between task1 (1000) and task2 (2000)
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task3.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: task1.id });

    expect(res.status).toBe(200);
    // Midpoint: 1000 + (2000 - 1000) / 2 = 1500
    expect(res.body.data.position).toBe(1500);

    const inDb = await taskRepository.findById(workspace.id, project.id, task3.id);
    expect(inDb.position).toBe(1500);
  });

  it('moves task to the end of column when afterTaskId is the last task', async () => {
    // Move task1 to after task3 (3000)
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: task3.id });

    expect(res.status).toBe(200);
    // 3000 + 1000 = 4000
    expect(res.body.data.position).toBe(4000);
  });

  it('moves task across status columns and records STATUS_CHANGED activity', async () => {
    // Move task1 from TODO to IN_PROGRESS
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ targetStatus: 'IN_PROGRESS', afterTaskId: null });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('IN_PROGRESS');
    expect(res.body.data.position).toBe(1000); // Empty destination column gets 1000

    const activities = await taskRepository.listActivities(workspace.id, task1.id);
    expect(activities[0].eventType).toBe('STATUS_CHANGED');
    expect(activities[0].metadata).toEqual({ from: 'TODO', to: 'IN_PROGRESS' });
  });

  it('moves task across status columns with an existing destination anchor task', async () => {
    // Put task2 into IN_PROGRESS first
    await taskRepository.updateTask(workspace.id, project.id, task2.id, {
      status: 'IN_PROGRESS',
      position: 1000,
    });

    // Move task1 into IN_PROGRESS after task2
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ targetStatus: 'IN_PROGRESS', afterTaskId: task2.id });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('IN_PROGRESS');
    expect(res.body.data.position).toBe(2000); // 1000 + 1000
  });

  it('recovers and rebalances column when legacy tasks have duplicate position = 0', async () => {
    // Force legacy duplicate positions (both 0)
    await prisma.task.update({ where: { id: task1.id }, data: { position: 0 } });
    await prisma.task.update({ where: { id: task2.id }, data: { position: 0 } });

    // Move task3 to top (afterTaskId: null)
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task3.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(200);
    // The other tasks should have been rebalanced to 1000 and 2000, and task3 inserted at 500
    expect(res.body.data.position).toBe(500);

    const rebalancedTask1 = await taskRepository.findById(
      workspace.id,
      project.id,
      task1.id
    );
    const rebalancedTask2 = await taskRepository.findById(
      workspace.id,
      project.id,
      task2.id
    );
    expect(rebalancedTask1.position).toBe(1000);
    expect(rebalancedTask2.position).toBe(2000);
  });

  it('detects no-op reordering and produces no duplicate activity events', async () => {
    // task1 is already first in TODO. Reordering after null is a no-op.
    const beforeActivities = await taskRepository.listActivities(workspace.id, task1.id);

    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ afterTaskId: null });

    expect(res.status).toBe(200);

    const afterActivities = await taskRepository.listActivities(workspace.id, task1.id);
    expect(afterActivities.length).toBe(beforeActivities.length);
  });

  it('automatically places task at the end of destination column when status is changed via regular PATCH', async () => {
    // task2 is in TODO. Change its status to DONE via standard PATCH /tasks/:taskId
    const res = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ status: 'DONE' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('DONE');
    expect(res.body.data.position).toBe(1000); // empty DONE column gets 0 + 1000

    // Now move task3 to DONE via standard PATCH
    const res2 = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task3.id}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ status: 'DONE' });

    expect(res2.status).toBe(200);
    expect(res2.body.data.status).toBe('DONE');
    expect(res2.body.data.position).toBe(2000); // 1000 + 1000
  });
});
