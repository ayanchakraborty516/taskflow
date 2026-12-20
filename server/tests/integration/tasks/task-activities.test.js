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

describe('Integration: Task Activity Timeline & Security (Phase 5.3D)', () => {
  const _prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser;
  let viewerUser;
  let nonProjectMemberUser;
  let otherWsUser;

  let ownerToken;
  let adminToken;
  let leadToken;
  let contributorToken;
  let viewerToken;
  let nonProjectMemberToken;
  let otherWsToken;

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
    nonProjectMemberUser = await userRepository.createUser({
      email: 'outsider@example.com',
      displayName: 'Oscar Outsider',
      passwordHash,
    });
    otherWsUser = await userRepository.createUser({
      email: 'alien@example.com',
      displayName: 'Zog Alien',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    nonProjectMemberToken = await loginHelper(nonProjectMemberUser.email);
    otherWsToken = await loginHelper(otherWsUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Task Timeline HQ',
      slug: 'task-timeline-hq',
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
      userId: nonProjectMemberUser.id,
      role: 'MEMBER',
    });

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Alpha Project',
      key: 'ALPHA',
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
    await projectRepository.addMember({
      workspaceId: workspace.id,
      projectId: project.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });

    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      title: 'Initial Feature Development',
      reporterId: leadUser.id,
    });
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('allows OWNER, ADMIN, LEAD, CONTRIBUTOR, and VIEWER to read activity timeline', async () => {
    // Generate some activities first
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: leadUser.id,
      eventType: 'STATUS_CHANGED',
      metadata: { from: 'TODO', to: 'IN_PROGRESS' },
    });

    for (const token of [
      ownerToken,
      adminToken,
      leadToken,
      contributorToken,
      viewerToken,
    ]) {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
        )
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.activities)).toBe(true);
      expect(res.body.data.activities.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.pagination).toBeDefined();
    }
  });

  it('denies non-project workspace member with 404 PROJECT_NOT_FOUND (anti-enumeration)', async () => {
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${nonProjectMemberToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('denies user from foreign workspace with 404 WORKSPACE_NOT_FOUND', async () => {
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${otherWsToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('returns 404 TASK_NOT_FOUND for non-existent or foreign task ID', async () => {
    const foreignTaskId = '123e4567-e89b-12d3-a456-426614174999';
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${foreignTaskId}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TASK_NOT_FOUND');
  });

  it('paginates activities properly and orders reverse-chronologically (createdAt DESC, id DESC)', async () => {
    // Record multiple distinct activities with slight timestamp difference
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: leadUser.id,
      eventType: 'STATUS_CHANGED',
      metadata: { from: 'TODO', to: 'IN_PROGRESS' },
    });
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: contributorUser.id,
      eventType: 'PRIORITY_CHANGED',
      metadata: { from: 'MEDIUM', to: 'HIGH' },
    });
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: leadUser.id,
      eventType: 'UPDATED',
      metadata: { fields: ['title'] },
    });

    const resPage1 = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities?page=1&limit=2`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(resPage1.status).toBe(200);
    expect(resPage1.body.data.activities).toHaveLength(2);
    expect(resPage1.body.data.pagination.page).toBe(1);
    expect(resPage1.body.data.pagination.limit).toBe(2);
    expect(resPage1.body.data.pagination.total).toBe(3);
    expect(resPage1.body.data.pagination.totalPages).toBe(2);

    // Most recent first: UPDATED
    expect(resPage1.body.data.activities[0].eventType).toBe('UPDATED');
    expect(resPage1.body.data.activities[1].eventType).toBe('PRIORITY_CHANGED');

    const resPage2 = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities?page=2&limit=2`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(resPage2.status).toBe(200);
    expect(resPage2.body.data.activities).toHaveLength(1);
    expect(resPage2.body.data.activities[0].eventType).toBe('STATUS_CHANGED');
  });

  it('handles deleted/null actor gracefully without 500 crash', async () => {
    // Direct record activity with null actorId
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: null,
      eventType: 'SYSTEM_EVENT',
      metadata: { note: 'system-migration' },
    });

    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(200);
    const systemActivity = res.body.data.activities.find(
      a => a.eventType === 'SYSTEM_EVENT'
    );
    expect(systemActivity).toBeDefined();
    expect(systemActivity.actor).toBeNull();
  });

  it('sanitizes metadata and prevents credential or email leakage', async () => {
    await taskRepository.recordActivity({
      workspaceId: workspace.id,
      taskId: task.id,
      actorId: leadUser.id,
      eventType: 'STATUS_CHANGED',
      metadata: {
        from: 'TODO',
        to: 'DONE',
        secretToken: 'leak-token',
        passwordHash: 'hash-leak',
      },
    });

    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(200);
    const act = res.body.data.activities[0];
    expect(act.metadata).toEqual({ from: 'TODO', to: 'DONE' });
    expect(act.metadata.secretToken).toBeUndefined();
    expect(act.metadata.passwordHash).toBeUndefined();
    // Actor sanitization
    expect(act.actor.displayName).toBe('Laura Lead');
    expect(act.actor.email).toBeUndefined();
    expect(act.actor.passwordHash).toBeUndefined();
  });

  it('preserves COMMENTED event history when a comment is deleted, without revealing body', async () => {
    // 1. Post a comment
    const commentRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Confidential discussion about credentials' });

    expect(commentRes.status).toBe(201);
    const commentId = commentRes.body.data.id;

    // 2. Delete the comment
    const delRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(delRes.status).toBe(200);

    // 3. Inspect activities timeline
    const timelineRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(timelineRes.status).toBe(200);
    const commentAct = timelineRes.body.data.activities.find(
      a => a.eventType === 'COMMENTED'
    );
    expect(commentAct).toBeDefined();
    expect(commentAct.metadata).toEqual({ commentId });
    expect(commentAct.metadata.content).toBeUndefined();
  });

  it('does not record duplicate activity rows on no-op task updates', async () => {
    // Initial update to set title
    await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Stable Title' });

    const timelineBefore = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    const countBefore = timelineBefore.body.data.activities.length;

    // Send identical title (no-op)
    const noopRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Stable Title' });

    expect(noopRes.status).toBe(200);

    const timelineAfter = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/activities`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(timelineAfter.body.data.activities.length).toBe(countBefore);
  });
});
