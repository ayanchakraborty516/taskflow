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

describe('Integration: Task Comments Management Backend (Phase 5.3C)', () => {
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
  let contributor2Token;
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
    contributor2Token = await loginHelper(contributorUser2.email);
    viewerToken = await loginHelper(viewerUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'TaskFlow Comments HQ',
      slug: 'taskflow-comments-hq',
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
      name: 'Collaboration Project',
      key: 'COL',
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
      key: 'COL-1',
      title: 'Discuss Database Concurrency Strategies',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('initially returns empty comments list with pagination metadata', async () => {
    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.comments).toEqual([]);
    expect(res.body.data.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    });
  });

  it('allows Project CONTRIBUTOR to create a comment with sanitized author projection and atomic COMMENTED activity', async () => {
    const res = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'PostgreSQL FOR UPDATE is performing well in benchmarks.' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.content).toBe(
      'PostgreSQL FOR UPDATE is performing well in benchmarks.'
    );
    expect(res.body.data.authorId).toBe(contributorUser1.id);
    expect(res.body.data.author).toEqual({
      id: contributorUser1.id,
      displayName: 'Charlie Dev',
      avatarUrl: null,
    });
    // Verify sensitive fields are stripped
    expect(res.body.data.author.email).toBeUndefined();
    expect(res.body.data.author.passwordHash).toBeUndefined();

    // Verify activity record in DB
    const activity = await prisma.taskActivity.findFirst({
      where: {
        workspaceId: workspace.id,
        taskId: task.id,
        eventType: 'COMMENTED',
      },
    });
    expect(activity).not.toBeNull();
    expect(activity.actorId).toBe(contributorUser1.id);
    expect(activity.metadata).toEqual({ commentId: res.body.data.id });
    // Verify comment content is NOT recorded in activity metadata
    expect(activity.metadata.content).toBeUndefined();
  });

  it('lists comments in chronological order (createdAt ASC) with pagination', async () => {
    // Create 3 comments
    for (let i = 1; i <= 3; i++) {
      await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: `Comment number ${i}` });
    }

    const res = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments?page=1&limit=2`
      )
      .set('Authorization', `Bearer ${viewerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.comments).toHaveLength(2);
    expect(res.body.data.comments[0].content).toBe('Comment number 1');
    expect(res.body.data.comments[1].content).toBe('Comment number 2');
    expect(res.body.data.pagination.total).toBe(3);
    expect(res.body.data.pagination.totalPages).toBe(2);
  });

  it('allows author to edit their comment within the 15-minute window', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Original text with typo' });

    const commentId = createRes.body.data.id;

    // Author edits within 15 minutes
    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Corrected text without typo' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.data.content).toBe('Corrected text without typo');
  });

  it('rejects editing comment after the 15-minute window expires (400)', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Old comment to age' });

    const commentId = createRes.body.data.id;

    // Simulate comment aged beyond 15 minutes
    const sixteenMinutesAgo = new Date(Date.now() - 16 * 60 * 1000);
    await prisma.taskComment.update({
      where: { id: commentId },
      data: { createdAt: sixteenMinutesAgo },
    });

    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Late edit attempt' });

    expect(updateRes.status).toBe(400);
    expect(updateRes.body.error.code).toBe('COMMENT_EDIT_WINDOW_EXPIRED');
  });

  it('forbids non-author contributor from editing another user comment (403)', async () => {
    // Contributor 1 creates comment
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Contributor 1 original' });

    const commentId = createRes.body.data.id;

    // Contributor 2 attempts to edit it
    const updateRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${contributor2Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Contributor 2 unauthorized edit' });

    expect(updateRes.status).toBe(403);
    expect(updateRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('allows author to delete their own comment', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Comment to be removed by author' });

    const commentId = createRes.body.data.id;

    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.removedCommentId).toBe(commentId);

    // Verify comment is removed from list
    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(listRes.body.data.comments).toHaveLength(0);
  });

  it('allows Project LEAD or Workspace ADMIN to moderate (delete) contributor comments', async () => {
    // Contributor creates comment
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Inappropriate content to moderate' });

    const commentId = createRes.body.data.id;

    // Lead moderates (deletes) it
    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.removedCommentId).toBe(commentId);
  });

  it('forbids other contributors from deleting another user comment (403)', async () => {
    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Contributor 1 protected comment' });

    const commentId = createRes.body.data.id;

    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${commentId}`
      )
      .set('Authorization', `Bearer ${contributor2Token}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(403);
    expect(deleteRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('safely stores and returns stored XSS payloads as plain-text JSON without execution', async () => {
    const xssPayload =
      '<script>alert("xss")</script><img src="x" onerror="stealCookies()">';

    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${contributor1Token}`)
      .set('x-taskflow-client', 'web')
      .send({ content: xssPayload });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.content).toBe(xssPayload);

    // List and verify it is returned as plain JSON string
    const listRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`);

    expect(listRes.body.data.comments[0].content).toBe(xssPayload);
  });

  it('validates request bodies and rejects empty content, oversized content, or null bytes', async () => {
    // Empty comment
    const emptyRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ content: '   ' });

    expect(emptyRes.status).toBe(400);

    // Comment > 5000 chars
    const longRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'a'.repeat(5001) });

    expect(longRes.status).toBe(400);

    // Null bytes
    const nullByteRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'Dangerous\0string' });

    expect(nullByteRes.status).toBe(400);
  });

  it('returns 404 COMMENT_NOT_FOUND when updating or deleting a non-existent comment', async () => {
    const nonExistentId = '123e4567-e89b-12d3-a456-426614174099';

    const patchRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${nonExistentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web')
      .send({ content: 'New text' });

    expect(patchRes.status).toBe(404);
    expect(patchRes.body.error.code).toBe('COMMENT_NOT_FOUND');

    const deleteRes = await request(app)
      .delete(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments/${nonExistentId}`
      )
      .set('Authorization', `Bearer ${leadToken}`)
      .set('x-taskflow-client', 'web');

    expect(deleteRes.status).toBe(404);
    expect(deleteRes.body.error.code).toBe('COMMENT_NOT_FOUND');
  });
});
