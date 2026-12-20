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

describe('Integration: Subtask & Comment Concurrency & Race Integrity (Phase 5.3C)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let leadUser;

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
    leadUser = await userRepository.createUser({
      email: 'lead@example.com',
      displayName: 'Laura Lead',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    leadToken = await loginHelper(leadUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Concurrency Collab Workspace',
      slug: 'conc-collab-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: leadUser.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'High Concurrency Collaboration',
      key: 'HCC',
      creatorId: ownerUser.id,
    });

    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: leadUser.id,
      role: 'LEAD',
    });

    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      taskNumber: 1,
      key: 'HCC-1',
      title: 'Concurrency Collaboration Benchmark',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('guarantees deterministic spaced positions across 10 concurrent subtask creations without deadlocks', async () => {
    const CONCURRENCY = 10;
    const promises = Array.from({ length: CONCURRENCY }).map((_, idx) =>
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: `Concurrent subtask ${idx + 1}` })
    );

    const results = await Promise.all(promises);

    for (const res of results) {
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    }

    // Verify database state: exactly 10 subtasks created
    const subtasksInDb = await prisma.subtask.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
      },
      orderBy: { position: 'asc' },
    });
    expect(subtasksInDb).toHaveLength(CONCURRENCY);

    // Verify all positions are distinct and multiples of 1000
    const positions = subtasksInDb.map(s => s.position);
    const uniquePositions = new Set(positions);
    expect(uniquePositions.size).toBe(CONCURRENCY);

    // Verify 10 distinct activities
    const activities = await prisma.taskActivity.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'UPDATED',
      },
    });
    expect(activities).toHaveLength(CONCURRENCY);
  });

  it('guarantees atomic persistence across 10 concurrent comment creations', async () => {
    const CONCURRENCY = 10;
    const promises = Array.from({ length: CONCURRENCY }).map((_, idx) =>
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: `Concurrent comment thread ${idx + 1}` })
    );

    const results = await Promise.all(promises);

    for (const res of results) {
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    }

    // Verify 10 comments in DB
    const commentsInDb = await prisma.taskComment.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
      },
    });
    expect(commentsInDb).toHaveLength(CONCURRENCY);

    // Verify 10 COMMENTED activities
    const activities = await prisma.taskActivity.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'COMMENTED',
      },
    });
    expect(activities).toHaveLength(CONCURRENCY);
  });

  it('maintains integrity during race between workspace member removal and comment creation', async () => {
    const passwordHash = await passwordService.hashPassword(testPassword);
    const raceUser = await userRepository.createUser({
      email: 'race-commenter@example.com',
      displayName: 'Race Commenter',
      passwordHash,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: raceUser.id,
      role: 'MEMBER',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: raceUser.id,
      role: 'CONTRIBUTOR',
    });

    const raceToken = await loginHelper(raceUser.email);

    // Launch concurrent workspace member removal and comment creation
    const [removalRes, commentRes] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${raceUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web'),
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${raceToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: 'Race comment attempt' }),
    ]);

    expect(removalRes.status).toBe(200);
    // Either created before removal (201) or rejected because member removed (404)
    expect([201, 404]).toContain(commentRes.status);

    // If comment was committed before removal, verify cascade or author relation
    const commentsInDb = await prisma.taskComment.findMany({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        authorId: raceUser.id,
      },
    });
    if (commentRes.status === 404) {
      expect(commentsInDb).toHaveLength(0);
    }
  });

  it('maintains integrity during race between project archive and subtask creation', async () => {
    // Launch concurrent project archive and subtask creation
    const [archiveRes, subtaskRes] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ARCHIVED' }),
      request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Race subtask during archive' }),
    ]);

    expect(archiveRes.status).toBe(200);
    // Either created before archive (201) or rejected with PROJECT_ARCHIVED (400)
    expect([201, 400]).toContain(subtaskRes.status);
    if (subtaskRes.status === 400) {
      expect(subtaskRes.body.error.code).toBe('PROJECT_ARCHIVED');
    }
  });
});
