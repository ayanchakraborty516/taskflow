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

describe('Integration: Task Assignee Security & RBAC Enforcement (Phase 5.3B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser;
  let viewerUser;
  let outsiderWorkspaceUser;
  let alienUser;

  let ownerToken;
  let adminToken;
  let leadToken;
  let contributorToken;
  let viewerToken;
  let outsiderWorkspaceToken;
  let alienToken;

  let workspace;
  let _otherWorkspace;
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

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    outsiderWorkspaceToken = await loginHelper(outsiderWorkspaceUser.email);
    alienToken = await loginHelper(alienUser.email);

    workspace = await workspaceRepository.createWorkspace({
      name: 'Primary Security Workspace',
      slug: 'prim-sec-ws',
      creatorId: ownerUser.id,
    });

    _otherWorkspace = await workspaceRepository.createWorkspace({
      name: 'Alien Workspace',
      slug: 'alien-sec-ws',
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
      name: 'Security Shield',
      key: 'SEC',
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
    // Note: outsiderWorkspaceUser is deliberately NOT added to project

    task = await taskRepository.createTask({
      workspaceId: workspace.id,
      projectId: project.id,
      taskNumber: 1,
      key: 'SEC-1',
      title: 'Harden Authentication Middleware',
      reporterId: ownerUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  describe('RBAC for Assignment Management', () => {
    it('allows Workspace OWNER to assign and unassign', async () => {
      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(201);

      const unassignRes = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(unassignRes.status).toBe(200);
    });

    it('allows Workspace ADMIN to assign and unassign without explicit project membership', async () => {
      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(201);

      const unassignRes = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');

      expect(unassignRes.status).toBe(200);
    });

    it('forbids Project CONTRIBUTOR from assigning or unassigning (403)', async () => {
      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(403);
      expect(assignRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

      const unassignRes = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');

      expect(unassignRes.status).toBe(403);
      expect(unassignRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('forbids Project VIEWER from assigning or unassigning (403)', async () => {
      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(403);
      expect(assignRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('returns 404 anti-enumeration for non-project workspace member', async () => {
      const listRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`);

      expect(listRes.status).toBe(404);
      expect(listRes.body.error.code).toBe('PROJECT_NOT_FOUND');

      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${outsiderWorkspaceToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(404);
      expect(assignRes.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('returns 404 for member belonging to a different workspace', async () => {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${alienToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });
  });

  describe('Target Assignee Eligibility Enforcement', () => {
    it('rejects assigning a user who is not a member of the workspace (400)', async () => {
      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: alienUser.id });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('NOT_A_WORKSPACE_MEMBER');
    });

    it('rejects assigning a workspace member who is not a member of the project (400)', async () => {
      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: outsiderWorkspaceUser.id });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('NOT_A_PROJECT_MEMBER');
    });

    it('rejects assigning a deactivated user (400)', async () => {
      // Deactivate contributorUser
      await prisma.user.update({
        where: { id: contributorUser.id },
        data: { isActive: false },
      });

      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('USER_INACTIVE');
    });
  });

  describe('Project Lifecycle State Enforcement', () => {
    it('blocks assigning users when project is ARCHIVED (400)', async () => {
      await prisma.project.update({
        where: { id: project.id },
        data: { status: 'ARCHIVED' },
      });

      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PROJECT_ARCHIVED');

      // But listing assignees should still succeed
      const listRes = await request(app)
        .get(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`);

      expect(listRes.status).toBe(200);
    });

    it('blocks assigning users when project is COMPLETED (400)', async () => {
      await prisma.project.update({
        where: { id: project.id },
        data: { status: 'COMPLETED' },
      });

      const res = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PROJECT_COMPLETED');
    });
  });

  describe('Assignee Edit Permission Elevation & Revocation', () => {
    it('allows an assigned contributor to edit task metadata, and revokes it upon unassignment', async () => {
      // 1. As an unassigned contributor (and non-reporter), attempting to edit title returns 403
      const preAssignEditRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Contributor Unauthorized Edit' });

      expect(preAssignEditRes.status).toBe(403);
      expect(preAssignEditRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

      // 2. Assign the contributor to the task
      const assignRes = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: contributorUser.id });

      expect(assignRes.status).toBe(201);

      // 3. Now the assigned contributor CAN edit title, description, priority, and due date!
      const postAssignEditRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          title: 'Authorized Edit by Assignee',
          priority: 'HIGH',
        });

      expect(postAssignEditRes.status).toBe(200);
      expect(postAssignEditRes.body.data.title).toBe('Authorized Edit by Assignee');
      expect(postAssignEditRes.body.data.priority).toBe('HIGH');

      // 4. Unassign the contributor
      const unassignRes = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(unassignRes.status).toBe(200);

      // 5. Contributor attempts to edit metadata again -> 403 Forbidden!
      const postUnassignEditRes = await request(app)
        .patch(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Contributor Post-Unassign Attempt' });

      expect(postUnassignEditRes.status).toBe(403);
      expect(postUnassignEditRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });

  describe('CSRF Protection', () => {
    it('rejects POST and DELETE assignee requests without CSRF header', async () => {
      const postNoCsrf = await request(app)
        .post(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .send({ userId: contributorUser.id });

      expect(postNoCsrf.status).toBe(400);
      expect(postNoCsrf.body.error.code).toBe('MISSING_REQUIRED_HEADER');

      const deleteNoCsrf = await request(app)
        .delete(
          `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`);

      expect(deleteNoCsrf.status).toBe(400);
      expect(deleteNoCsrf.body.error.code).toBe('MISSING_REQUIRED_HEADER');
    });
  });
});
