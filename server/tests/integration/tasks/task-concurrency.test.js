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
import taskService from '../../../src/modules/tasks/task.service.js';

describe('Integration: Real PostgreSQL Concurrency & Atomic Task Key Acceptance (Phase 5.3A)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let contributorUser;
  let ownerToken;
  let contributorToken;

  let workspace;
  let project;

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
    contributorUser = await userRepository.createUser({
      email: 'contributor@example.com',
      displayName: 'Charlie Contributor',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    contributorToken = await loginHelper(contributorUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Concurrency Workspace',
      slug: 'conc-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: contributorUser.id,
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
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // A. 20 SIMULTANEOUS TASK CREATIONS IN THE SAME PROJECT
  // =========================================================================
  it('A. 20 simultaneous task creations receive sequential, unique taskNumbers and keys with zero deadlocks', async () => {
    const totalRequests = 20;

    const promises = Array.from({ length: totalRequests }, (_, i) =>
      request(app)
        .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: `Concurrent Task ${i + 1}`,
          priority: 'MEDIUM',
        })
    );

    const responses = await Promise.all(promises);

    // All must succeed with 201
    for (const res of responses) {
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    }

    const taskNumbers = responses.map(r => r.body.data.taskNumber);
    const keys = responses.map(r => r.body.data.key);

    // Verify 20 unique task numbers exactly spanning 1..20
    const sortedNumbers = [...taskNumbers].sort((a, b) => a - b);
    const expectedNumbers = Array.from({ length: totalRequests }, (_, i) => i + 1);
    expect(sortedNumbers).toEqual(expectedNumbers);

    // Verify 20 distinct keys
    const uniqueKeys = new Set(keys);
    expect(uniqueKeys.size).toBe(totalRequests);
    for (let i = 1; i <= totalRequests; i++) {
      expect(uniqueKeys.has(`HCP-${i}`)).toBe(true);
    }

    // Verify database committed state
    const dbProject = await prisma.project.findUnique({
      where: { id: project.id },
    });
    expect(dbProject.taskSequence).toBe(totalRequests);

    const countInDb = await prisma.task.count({
      where: { projectId: project.id },
    });
    expect(countInDb).toBe(totalRequests);
  });

  // =========================================================================
  // B. TASK CREATION RACING WITH PROJECT ARCHIVE
  // =========================================================================
  it('B. Task creation serializes safely with project archive; no task is committed once archived', async () => {
    // Coordinate: One transaction updates status to ARCHIVED while task creation is attempted
    const archivePromise = prisma.$transaction(async tx => {
      // Lock projects row FOR UPDATE
      await tx.$queryRaw`
        SELECT id FROM "projects" WHERE id = ${project.id}::uuid FOR UPDATE
      `;
      await new Promise(r => setTimeout(r, 50));
      return tx.project.update({
        where: { id: project.id },
        data: { status: 'ARCHIVED' },
      });
    });

    const createPromise = request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Raced Task' });

    const [archiveResult, createResult] = await Promise.all([
      archivePromise,
      createPromise,
    ]);

    expect(archiveResult.status).toBe('ARCHIVED');
    // Task creation must either have committed before the archive lock, or have been rejected with 400 PROJECT_ARCHIVED
    if (createResult.status === 201) {
      expect(createResult.body.data.key).toBe('HCP-1');
    } else {
      expect(createResult.status).toBe(400);
      expect(createResult.body.error.code).toBe('PROJECT_ARCHIVED');
    }

    // Subsequent creation must definitely fail with 400
    const subsequentRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'After Archive Task' });
    expect(subsequentRes.status).toBe(400);
    expect(subsequentRes.body.error.code).toBe('PROJECT_ARCHIVED');
  });

  // =========================================================================
  // C. TASK CREATION IN COMPLETED PROJECT REJECTED
  // =========================================================================
  it('C. Task creation in COMPLETED project is strictly rejected', async () => {
    await prisma.project.update({
      where: { id: project.id },
      data: { status: 'COMPLETED' },
    });

    const res = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Task in Completed Project' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PROJECT_COMPLETED');
  });

  // =========================================================================
  // D. PROJECT MEMBER REMOVAL WHILE CREATING A TASK
  // =========================================================================
  it('D. Project member removal revokes task creation capability via transaction row lock', async () => {
    // Interleave: Lock projects row in removal transaction, remove contributor, commit
    const removePromise = prisma.$transaction(async tx => {
      await tx.$queryRaw`
        SELECT id FROM "projects" WHERE id = ${project.id}::uuid FOR UPDATE
      `;
      await new Promise(r => setTimeout(r, 60));
      return tx.projectMember.delete({
        where: {
          projectId_userId: {
            projectId: project.id,
            userId: contributorUser.id,
          },
        },
      });
    });

    const createPromise = request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${contributorToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Task by Removed Member' });

    const [_removeResult, createResult] = await Promise.all([
      removePromise,
      createPromise,
    ]);

    // Either completed before removal or rejected after removal
    if (createResult.status === 201) {
      expect(createResult.body.data.key).toBe('HCP-1');
    } else {
      expect(createResult.status).toBe(404);
      expect(createResult.body.error.code).toBe('PROJECT_NOT_FOUND');
    }
  });

  // =========================================================================
  // E. WORKSPACE MEMBER REMOVAL WHILE CREATING A TASK
  // =========================================================================
  it('E. Workspace member removal revokes task creation capability without lock inversion', async () => {
    const removeWsMemberPromise = prisma.$transaction(async tx => {
      // Workspace removal locks workspaces FOR UPDATE
      await tx.$queryRaw`
        SELECT id FROM "workspaces" WHERE id = ${workspace.id}::uuid FOR UPDATE
      `;
      await new Promise(r => setTimeout(r, 60));
      return tx.workspaceMember.delete({
        where: {
          workspaceId_userId: {
            workspaceId: workspace.id,
            userId: contributorUser.id,
          },
        },
      });
    });

    const createPromise = request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${contributorToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Task by Departed Workspace Member' });

    const [_removeResult, createResult] = await Promise.all([
      removeWsMemberPromise,
      createPromise,
    ]);

    // If create waited for workspace FOR KEY SHARE, it resumes after delete commits,
    // sees workspace member deleted, and safely returns 404
    if (createResult.status === 404) {
      expect(createResult.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    } else {
      expect(createResult.status).toBe(201);
    }
  });

  // =========================================================================
  // F. CONCURRENT TASK METADATA UPDATES
  // =========================================================================
  it('F. Two concurrent task updates serialize safely without overwriting fields', async () => {
    // Create base task
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({
        title: 'Initial Title',
        description: 'Initial Description',
      });
    const taskId = createRes.body.data.id;

    // Run 2 parallel updates: update A modifies title; update B modifies status
    const updateA = request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Modified Title' });

    const updateB = request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ status: 'IN_PROGRESS' });

    const [resA, resB] = await Promise.all([updateA, updateB]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    // Final task state in DB must contain both updates
    const finalTask = await prisma.task.findUnique({
      where: { id: taskId },
    });
    expect(finalTask.title).toBe('Modified Title');
    expect(finalTask.status).toBe('IN_PROGRESS');
  });

  // =========================================================================
  // G. TRANSACTION ROLLBACK RESTORES TASK SEQUENCE AND LEAVES NO TASK
  // =========================================================================
  it('G. Transaction rollback on failed task creation restores task sequence and creates no row', async () => {
    const initialProject = await prisma.project.findUnique({
      where: { id: project.id },
    });
    const initialSeq = initialProject.taskSequence;

    // Attempt creation with an intentional failure inside interactive transaction
    let errorCaught = null;
    try {
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`
          SELECT id FROM "workspaces" WHERE id = ${workspace.id}::uuid FOR KEY SHARE
        `;
        await tx.$queryRaw`
          SELECT id FROM "projects" WHERE id = ${project.id}::uuid FOR UPDATE
        `;

        // Increment sequence
        await tx.$queryRaw`
          UPDATE "projects" SET "task_sequence" = "task_sequence" + 1
          WHERE id = ${project.id}::uuid
        `;

        // Force an intentional constraint violation (null required title)
        await tx.$queryRaw`
          INSERT INTO "tasks" ("id", "workspace_id", "project_id", "task_number", "key", "title", "reporter_id", "status", "priority", "created_at", "updated_at")
          VALUES (gen_random_uuid(), ${workspace.id}::uuid, ${project.id}::uuid, 999, 'HCP-999', NULL, ${ownerUser.id}::uuid, 'TODO', 'MEDIUM', NOW(), NOW())
        `;
      });
    } catch (err) {
      errorCaught = err;
    }

    expect(errorCaught).not.toBeNull();

    // Verify task sequence was NOT permanently incremented
    const finalProject = await prisma.project.findUnique({
      where: { id: project.id },
    });
    expect(finalProject.taskSequence).toBe(initialSeq);

    // Verify no task exists with key HCP-999
    const taskCount = await prisma.task.count({
      where: { projectId: project.id, key: 'HCP-999' },
    });
    expect(taskCount).toBe(0);
  });

  // =========================================================================
  // H. SEQUENCE APPROACHING INT MAXIMUM (OVERFLOW PROTECTION)
  // =========================================================================
  it('H. Handles sequence approaching Int maximum safely with TASK_SEQUENCE_OVERFLOW', async () => {
    // Set project taskSequence to max integer 2147483647
    await prisma.project.update({
      where: { id: project.id },
      data: { taskSequence: 2147483647 },
    });

    let error = null;
    try {
      await taskService.createTask({
        workspaceId: workspace.id,
        projectId: project.id,
        userId: ownerUser.id,
        workspaceRole: 'OWNER',
        data: { title: 'Overflow Task' },
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.code).toBe('TASK_SEQUENCE_OVERFLOW');
    expect(error.statusCode).toBe(400);
  });
});
