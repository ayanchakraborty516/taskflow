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

describe('Integration: Subtask & Comment Collaboration Security & RBAC (Phase 5.3C)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser;
  let viewerUser;
  let outsiderWorkspaceUser;
  let alienUser;

  let _ownerToken;
  let _adminToken;
  let leadToken;
  let contributorToken;
  let viewerToken;
  let outsiderWorkspaceToken;
  let alienToken;

  let workspace;
  let _otherWorkspace;
  let project;
  let task;
  let subtask;
  let comment;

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
    alienUser = await userRepository.createUser({
      email: 'alien@example.com',
      displayName: 'Zog Alien',
      passwordHash,
    });

    _ownerToken = await loginHelper(ownerUser.email);
    _adminToken = await loginHelper(adminUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    outsiderWorkspaceToken = await loginHelper(outsiderWorkspaceUser.email);
    alienToken = await loginHelper(alienUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Primary Collaboration Workspace',
      slug: 'prim-collab-ws',
      creatorId: ownerUser.id,
    });

    _otherWorkspace = await workspaceRepository.createWorkspace({
      name: 'Alien Workspace',
      slug: 'alien-collab-ws',
      creatorId: alienUser.id,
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

    project = await projectRepository.createProject({
      workspaceId: workspace.id,
      name: 'Security Benchmark Project',
      key: 'SBP',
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
      taskNumber: 1,
      key: 'SBP-1',
      title: 'Security Testing Parent Task',
      reporterId: ownerUser.id,
    });

    subtask = await taskRepository.createSubtask({
      workspaceId: workspace.id,
      taskId: task.id,
      title: 'Existing Subtask 1',
      position: 1000,
    });

    comment = await taskRepository.createComment({
      workspaceId: workspace.id,
      taskId: task.id,
      authorId: leadUser.id,
      content: 'Existing comment by Lead',
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  describe('Project VIEWER Restrictions', () => {
    it('allows VIEWER to read subtasks and comments', async () => {
      const subRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(subRes.status).toBe(200);

      const commRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(commRes.status).toBe(200);
    });

    it('forbids VIEWER from creating subtasks (403)', async () => {
      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Viewer attempt' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('forbids VIEWER from updating subtasks (403)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtask.id}`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ isCompleted: true });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('forbids VIEWER from deleting subtasks (403)', async () => {
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtask.id}`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('forbids VIEWER from creating comments (403)', async () => {
      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: 'Viewer comment attempt' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });

  describe('Anti-Enumeration for Non-Project Workspace Members', () => {
    it('returns 404 PROJECT_NOT_FOUND on subtasks for non-project member', async () => {
      const getRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`);
      expect(getRes.status).toBe(404);
      expect(getRes.body.error.code).toBe('PROJECT_NOT_FOUND');

      const postRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Stealth subtask' });
      expect(postRes.status).toBe(404);
      expect(postRes.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('returns 404 PROJECT_NOT_FOUND on comments for non-project member', async () => {
      const getRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`);
      expect(getRes.status).toBe(404);
      expect(getRes.body.error.code).toBe('PROJECT_NOT_FOUND');

      const postRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: 'Stealth comment' });
      expect(postRes.status).toBe(404);
      expect(postRes.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('returns 404 WORKSPACE_NOT_FOUND for user in a different workspace', async () => {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${alienToken}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });
  });

  describe('Project Lifecycle State Enforcement', () => {
    it('blocks subtask and comment writes when project is ARCHIVED (400)', async () => {
      await prisma.project.update({
        where: { id: project.id },
        data: { status: 'ARCHIVED' },
      });

      // Subtask write
      const subRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Post-archive subtask' });
      expect(subRes.status).toBe(400);
      expect(subRes.body.error.code).toBe('PROJECT_ARCHIVED');

      // Comment write
      const commRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: 'Post-archive comment' });
      expect(commRes.status).toBe(400);
      expect(commRes.body.error.code).toBe('PROJECT_ARCHIVED');

      // Reads still succeed
      const readSubRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`);
      expect(readSubRes.status).toBe(200);

      const readCommRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${leadToken}`);
      expect(readCommRes.status).toBe(200);
    });

    it('blocks subtask and comment writes when project is COMPLETED (400)', async () => {
      await prisma.project.update({
        where: { id: project.id },
        data: { status: 'COMPLETED' },
      });

      const subRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Post-complete subtask' });
      expect(subRes.status).toBe(400);
      expect(subRes.body.error.code).toBe('PROJECT_COMPLETED');
    });
  });

  describe('Contributor Assignee Elevation for Subtask Title Edits', () => {
    it('restricts unassigned contributor from editing subtask title, but allows when assigned', async () => {
      // 1. Unassigned contributor attempts to edit title -> 403 Forbidden
      const unassignedEditRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtask.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Contributor unauthorized title edit' });

      expect(unassignedEditRes.status).toBe(403);
      expect(unassignedEditRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

      // 2. Assign contributor to the parent task
      await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      // 3. Now assigned contributor CAN edit title!
      const assignedEditRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks/${subtask.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Authorized title edit by assigned contributor' });

      expect(assignedEditRes.status).toBe(200);
      expect(assignedEditRes.body.data.title).toBe(
        'Authorized title edit by assigned contributor'
      );
    });
  });

  describe('Cross-Task Scoping Security', () => {
    it('rejects accessing or mutating subtask or comment using a foreign taskId in URL path (404)', async () => {
      // Create a second task
      const task2 = await taskRepository.createTask({
        workspaceId: workspace.id,
        projectId: project.id,
        taskNumber: 2,
        key: 'SBP-2',
        title: 'Second Task',
        reporterId: ownerUser.id,
      });

      // Try to patch subtask of task 1 using task 2's URL
      const foreignSubtaskRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}/subtasks/${subtask.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ isCompleted: true });

      expect(foreignSubtaskRes.status).toBe(404);
      expect(foreignSubtaskRes.body.error.code).toBe('SUBTASK_NOT_FOUND');

      // Try to patch comment of task 1 using task 2's URL
      const foreignCommentRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task2.id}/comments/${comment.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ content: 'Cross-task comment edit' });

      expect(foreignCommentRes.status).toBe(404);
      expect(foreignCommentRes.body.error.code).toBe('COMMENT_NOT_FOUND');
    });
  });

  describe('CSRF Header Enforcement', () => {
    it('rejects subtask and comment mutations without x-taskflow-client header (400)', async () => {
      const subNoCsrf = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/subtasks`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ title: 'No CSRF' });

      expect(subNoCsrf.status).toBe(400);
      expect(subNoCsrf.body.error.code).toBe('MISSING_REQUIRED_HEADER');

      const commNoCsrf = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/comments`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ content: 'No CSRF comment' });

      expect(commNoCsrf.status).toBe(400);
      expect(commNoCsrf.body.error.code).toBe('MISSING_REQUIRED_HEADER');
    });
  });
});
