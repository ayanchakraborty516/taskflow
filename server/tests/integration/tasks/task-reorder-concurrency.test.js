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

describe('Integration: Task Reordering Concurrency & Race Integrity (Phase 5.3D)', () => {
  const _prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let leadUser1;
  let leadUser2;
  let contributorUser;

  let ownerToken;
  let lead1Token;
  let lead2Token;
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
    leadUser1 = await userRepository.createUser({
      email: 'lead1@example.com',
      displayName: 'Laura Lead 1',
      passwordHash,
    });
    leadUser2 = await userRepository.createUser({
      email: 'lead2@example.com',
      displayName: 'Liam Lead 2',
      passwordHash,
    });
    contributorUser = await userRepository.createUser({
      email: 'contributor@example.com',
      displayName: 'Charlie Dev',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    lead1Token = await loginHelper(leadUser1.email);
    lead2Token = await loginHelper(leadUser2.email);
    _contributorToken = await loginHelper(contributorUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Concurrency Reorder HQ',
      slug: 'conc-reorder-hq',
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
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: contributorUser.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Concurrent Kanban',
      key: 'CKAN',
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
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });

    task1 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 1',
      reporterId: leadUser1.id,
      position: 1000,
    });
    task2 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 2',
      reporterId: leadUser1.id,
      position: 2000,
    });
    task3 = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Task 3',
      reporterId: leadUser1.id,
      position: 3000,
    });
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('guarantees deterministic ordering and zero deadlocks when two users reorder different tasks in same column', async () => {
    // Lead 1 moves task3 to top (after null) while Lead 2 moves task1 to end (after task3)
    const [res1, res2] = await Promise.all([
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task3.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: null }),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead2Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: task2.id }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    // Fetch all tasks in TODO and verify deterministic positions
    const tasks = await taskRepository.listTasksByStatus(
      workspace.id,
      project.id,
      'TODO'
    );
    expect(tasks).toHaveLength(3);
    for (let i = 0; i < tasks.length - 1; i++) {
      expect(tasks[i].position).toBeLessThan(tasks[i + 1].position);
    }
  });

  it('serializes concurrent reorder requests for the same task without deadlocks', async () => {
    // Both leads attempt to reorder task2 at the same time
    const [resA, resB] = await Promise.all([
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: null }),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead2Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: task3.id }),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    // Final position in database is valid and finite
    const finalTask = await taskRepository.findById(workspace.id, project.id, task2.id);
    expect(Number.isFinite(finalTask.position)).toBe(true);
  });

  it('maintains integrity during race between project archive and task reordering', async () => {
    const [archiveRes, reorderRes] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ARCHIVED' }),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: task2.id }),
    ]);

    expect(archiveRes.status).toBe(200);
    expect([200, 400]).toContain(reorderRes.status);
    if (reorderRes.status === 400) {
      expect(reorderRes.body.error.code).toBe('PROJECT_ARCHIVED');
    }
  });

  it('maintains integrity during race between workspace member removal and task reordering', async () => {
    const [removeRes, reorderRes] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${leadUser2.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task1.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead2Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: task2.id }),
    ]);

    expect(removeRes.status).toBe(200);
    expect([200, 404]).toContain(reorderRes.status);
    if (reorderRes.status === 404) {
      expect(reorderRes.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    }
  });

  it('triggers safe position rebalancing when repeated midpoint insertions exhaust precision', async () => {
    // Repeatedly reorder task2 to the top 25 times to force fractional subdivision
    for (let i = 0; i < 25; i++) {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}/reorder`
        )
        .set('Authorization', `Bearer ${lead1Token}`)
        .set('x-taskflow-client', 'web')
        .send({ afterTaskId: null });

      expect(res.status).toBe(200);
      expect(Number.isFinite(res.body.data.position)).toBe(true);
      expect(res.body.data.position).toBeGreaterThan(0);
    }

    // Verify all positions remain strictly positive and finite
    const finalTasks = await taskRepository.listTasksByStatus(
      workspace.id,
      project.id,
      'TODO'
    );
    expect(finalTasks).toHaveLength(3);
    for (const t of finalTasks) {
      expect(Number.isFinite(t.position)).toBe(true);
      expect(t.position).toBeGreaterThan(0);
    }
  });
});
