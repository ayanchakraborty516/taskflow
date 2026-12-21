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

describe('Integration: Secure Task Core Backend (Phase 5.3A)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let contributorUser;
  let viewerUser;

  let ownerToken;
  let adminToken;
  let contributorToken;
  let viewerToken;

  let workspace;
  let project;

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
    contributorUser = await userRepository.createUser({
      email: 'contributor@example.com',
      displayName: 'Charlie Contributor',
      passwordHash,
    });
    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Eve Viewer',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'TaskFlow HQ',
      slug: 'taskflow-hq',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: adminUser.id,
      role: 'ADMIN',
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

    // Create Project where Alice Owner is LEAD
    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Core Engine',
      key: 'ENG',
      description: 'Core engine platform project',
      creatorId: ownerUser.id,
    });

    // Add Charlie as CONTRIBUTOR and Eve as VIEWER
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // 1. CREATE TASK (POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks)
  // =========================================================================
  describe('Create Task (POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks)', () => {
    it('A. Project LEAD creates task with HTTP 201, atomic key ENG-1, and default TODO status', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Implement Database Connection Pool',
          description: 'Set up resilient connection pooling',
          priority: 'HIGH',
          dueDate: '2026-12-31T23:59:59.000Z',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.workspaceId).toBe(workspace.id);
      expect(res.body.data.projectId).toBe(project.id);
      expect(res.body.data.taskNumber).toBe(1);
      expect(res.body.data.key).toBe('ENG-1');
      expect(res.body.data.title).toBe('Implement Database Connection Pool');
      expect(res.body.data.description).toBe('Set up resilient connection pooling');
      expect(res.body.data.status).toBe('TODO');
      expect(res.body.data.priority).toBe('HIGH');
      expect(res.body.data.reporterId).toBe(ownerUser.id);
      expect(res.body.data.reporter.email).toBe(ownerUser.email);
      expect(res.body.data.dueDate).toBe('2026-12-31T23:59:59.000Z');
      expect(res.body.data.position).toBe(1000);
      expect(res.body.data.createdAt).toBeDefined();
      expect(res.body.data.updatedAt).toBeDefined();
    });

    it('B. Project CONTRIBUTOR creates task with incremental atomic key ENG-2', async () => {
      // First task created by Owner
      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Task 1' });

      // Second task created by Contributor
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Setup Redis Caching',
          priority: 'MEDIUM',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.taskNumber).toBe(2);
      expect(res.body.data.key).toBe('ENG-2');
      expect(res.body.data.position).toBe(2000);
      expect(res.body.data.reporterId).toBe(contributorUser.id);
      expect(res.body.data.priority).toBe('MEDIUM');
      expect(res.body.data.dueDate).toBeNull();
    });

    it('C. Workspace ADMIN without explicit project membership creates task via administrative override', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Admin Created Task',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reporterId).toBe(adminUser.id);
    });

    it('D. Normalizes dueDate timezone offset into UTC ISO-8601 string', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Offset Date Test',
          dueDate: '2026-11-20T20:30:00+05:30',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.dueDate).toBe('2026-11-20T15:00:00.000Z');
    });

    it('E. Rejects invalid inputs with HTTP 400 VALIDATION_ERROR', async () => {
      // Empty title
      const res1 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: '   ' });
      expect(res1.status).toBe(400);
      expect(res1.body.error.code).toBe('VALIDATION_ERROR');

      // Title exceeding 200 characters
      const res2 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'A'.repeat(201) });
      expect(res2.status).toBe(400);

      // Invalid priority
      const res3 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Valid Title', priority: 'INVALID_PRIORITY' });
      expect(res3.status).toBe(400);

      // Client attempting to supply forbidden fields
      const res4 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Hacked Task',
          key: 'ENG-999',
          taskNumber: 999,
          reporterId: adminUser.id,
          status: 'DONE',
        });
      expect(res4.status).toBe(400);
    });
  });

  // =========================================================================
  // 2. LIST TASKS (GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks)
  // =========================================================================
  describe('List Tasks (GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks)', () => {
    beforeEach(async () => {
      // Seed 5 tasks
      for (let i = 1; i <= 5; i++) {
        await request(app)
          .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('x-taskflow-client', 'web')
          .send({
            title: `Task #${i}`,
            description: i === 4 ? 'Review 50%_complete' : null,
            priority: i % 2 === 0 ? 'HIGH' : 'LOW',
            dueDate: `2026-12-0${i}T00:00:00.000Z`,
          });
      }
    });

    it('A. Lists tasks with pagination envelope and deterministic ordering', async () => {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks?page=1&limit=3`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.tasks).toHaveLength(3);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 3,
        total: 5,
        totalPages: 2,
      });
    });

    it('B. Filters tasks by priority', async () => {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks?priority=HIGH`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.tasks).toHaveLength(2);
      expect(res.body.data.tasks.every(t => t.priority === 'HIGH')).toBe(true);
    });

    it('C. Sorts tasks deterministically by taskNumber asc and desc', async () => {
      const resAsc = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks?sortBy=taskNumber&sortOrder=asc`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web');

      expect(resAsc.status).toBe(200);
      const keysAsc = resAsc.body.data.tasks.map(t => t.key);
      expect(keysAsc).toEqual(['ENG-1', 'ENG-2', 'ENG-3', 'ENG-4', 'ENG-5']);

      const resDesc = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks?sortBy=taskNumber&sortOrder=desc`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web');

      expect(resDesc.status).toBe(200);
      const keysDesc = resDesc.body.data.tasks.map(t => t.key);
      expect(keysDesc).toEqual(['ENG-5', 'ENG-4', 'ENG-3', 'ENG-2', 'ENG-1']);
    });

    it('searches the whole project before filtering and paging, with literal wildcard characters', async () => {
      const search = query =>
        request(app)
          .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
          .query({ sortBy: 'position', sortOrder: 'asc', limit: 1, ...query })
          .set('Authorization', `Bearer ${viewerToken}`)
          .expect(200);

      const page = await search({ search: 'tAsK #', priority: 'HIGH', page: 2 });
      expect(page.body.data.tasks.map(t => t.key)).toEqual(['ENG-4']);
      expect(page.body.data.pagination).toEqual({
        page: 2,
        limit: 1,
        total: 2,
        totalPages: 2,
      });

      for (const term of ['eng-4', '%', '_', 'REVIEW']) {
        const result = await search({ search: term });
        expect(result.body.data.tasks.map(t => t.key)).toEqual(['ENG-4']);
        expect(result.body.data.pagination.total).toBe(1);
      }
    });
  });

  // =========================================================================
  // 3. GET TASK DETAILS (GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId)
  // =========================================================================
  describe('Get Task Details (GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId)', () => {
    it('A. Retrieves task details with reporter profile', async () => {
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Detail Check Task',
          description: 'Detailed instructions',
          priority: 'URGENT',
        });

      const taskId = createRes.body.data.id;

      const res = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(taskId);
      expect(res.body.data.title).toBe('Detail Check Task');
      expect(res.body.data.reporter.displayName).toBe('Alice Owner');
    });

    it('B. Returns HTTP 404 TASK_NOT_FOUND for non-existent taskId', async () => {
      const nonExistentId = '123e4567-e89b-12d3-a456-426614174999';
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${nonExistentId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('TASK_NOT_FOUND');
    });
  });

  // =========================================================================
  // 4. UPDATE TASK (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId)
  // =========================================================================
  describe('Update Task (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId)', () => {
    let testTask;

    beforeEach(async () => {
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Initial Title',
          description: 'Initial Description',
          priority: 'MEDIUM',
          dueDate: '2026-11-30T00:00:00.000Z',
        });
      testTask = createRes.body.data;
    });

    it('A. Project LEAD updates title and description, recording UPDATED activity', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${testTask.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Updated Title',
          description: 'Updated Description',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.title).toBe('Updated Title');
      expect(res.body.data.description).toBe('Updated Description');
      expect(res.body.data.status).toBe('TODO'); // Unchanged

      // Verify activity in DB
      const activities = await prisma.taskActivity.findMany({
        where: { taskId: testTask.id },
      });
      expect(activities.map(a => a.eventType).sort()).toEqual(['CREATED', 'UPDATED']);
      const update = activities.find(a => a.eventType === 'UPDATED');
      expect(update.actorId).toBe(ownerUser.id);
      expect(update.metadata).toEqual({ fields: ['title', 'description'] });
    });

    it('B. Project LEAD transitions status (TODO -> IN_PROGRESS), recording STATUS_CHANGED activity', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${testTask.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          status: 'IN_PROGRESS',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('IN_PROGRESS');

      const activities = await prisma.taskActivity.findMany({
        where: { taskId: testTask.id, eventType: 'STATUS_CHANGED' },
      });
      expect(activities).toHaveLength(1);
      expect(activities[0].metadata).toEqual({ from: 'TODO', to: 'IN_PROGRESS' });
    });

    it('C. Updates priority, recording PRIORITY_CHANGED activity', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${testTask.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          priority: 'URGENT',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.priority).toBe('URGENT');

      const activities = await prisma.taskActivity.findMany({
        where: { taskId: testTask.id, eventType: 'PRIORITY_CHANGED' },
      });
      expect(activities).toHaveLength(1);
      expect(activities[0].metadata).toEqual({ from: 'MEDIUM', to: 'URGENT' });
    });

    it('D. Clears dueDate to null', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${testTask.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          dueDate: null,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.dueDate).toBeNull();
    });

    it('E. Rejects empty update payload with HTTP 400', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${testTask.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
