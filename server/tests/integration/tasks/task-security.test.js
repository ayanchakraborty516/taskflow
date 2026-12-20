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

describe('Integration: Task Security, Authorization & Tenant Isolation (Phase 5.3A)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let wsAOwner;
  let wsAContributor;
  let wsAViewer;
  let wsAOtherMember;
  let wsBUser;

  let tokenAOwner;
  let tokenAContributor;
  let tokenAViewer;
  let tokenAOtherMember;
  let tokenBUser;

  let wsA;
  let wsB;
  let projA1;
  let projA2;
  let projB;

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

    wsAOwner = await userRepository.createUser({
      email: 'a.owner@example.com',
      displayName: 'Alice Owner',
      passwordHash,
    });
    wsAContributor = await userRepository.createUser({
      email: 'a.contributor@example.com',
      displayName: 'Charlie Contributor',
      passwordHash,
    });
    wsAViewer = await userRepository.createUser({
      email: 'a.viewer@example.com',
      displayName: 'Eve Viewer',
      passwordHash,
    });
    wsAOtherMember = await userRepository.createUser({
      email: 'a.other@example.com',
      displayName: 'Oscar Other',
      passwordHash,
    });
    wsBUser = await userRepository.createUser({
      email: 'b.user@example.com',
      displayName: 'Bob Foreign',
      passwordHash,
    });

    tokenAOwner = await loginHelper(wsAOwner.email);
    tokenAContributor = await loginHelper(wsAContributor.email);
    tokenAViewer = await loginHelper(wsAViewer.email);
    tokenAOtherMember = await loginHelper(wsAOtherMember.email);
    tokenBUser = await loginHelper(wsBUser.email);

    // Setup Workspace A
    wsA = await workspaceRepository.createWorkspace({
      name: 'Workspace A',
      slug: 'ws-a',
      creatorId: wsAOwner.id,
    });
    await workspaceRepository.addMember({
      workspaceId: wsA.id,
      userId: wsAContributor.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: wsA.id,
      userId: wsAViewer.id,
      role: 'VIEWER',
    });
    await workspaceRepository.addMember({
      workspaceId: wsA.id,
      userId: wsAOtherMember.id,
      role: 'MEMBER',
    });

    // Setup Workspace B
    wsB = await workspaceRepository.createWorkspace({
      name: 'Workspace B',
      slug: 'ws-b',
      creatorId: wsBUser.id,
    });

    // Proj A1 (in Workspace A): Owner is LEAD, Contributor is CONTRIBUTOR, Viewer is VIEWER
    projA1 = await projectRepository.createProject({
      workspaceId: wsA.id,
      name: 'Project A1',
      key: 'PAONE',
      creatorId: wsAOwner.id,
    });
    await projectRepository.addMember({
      workspaceId: wsA.id,
      projectId: projA1.id,
      userId: wsAContributor.id,
      role: 'CONTRIBUTOR',
    });
    await projectRepository.addMember({
      workspaceId: wsA.id,
      projectId: projA1.id,
      userId: wsAViewer.id,
      role: 'VIEWER',
    });

    // Proj A2 (in Workspace A): Private to Owner and Viewer (where Viewer is appointed LEAD)
    projA2 = await projectRepository.createProject({
      workspaceId: wsA.id,
      name: 'Project A2 Special',
      key: 'PATWO',
      creatorId: wsAOwner.id,
    });
    await projectRepository.addMember({
      workspaceId: wsA.id,
      projectId: projA2.id,
      userId: wsAViewer.id,
      role: 'LEAD',
    });

    // Proj B (in Workspace B)
    projB = await projectRepository.createProject({
      workspaceId: wsB.id,
      name: 'Project B1',
      key: 'PBONE',
      creatorId: wsBUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // 1. CROSS-TENANT ISOLATION
  // =========================================================================
  describe('Cross-Tenant Isolation', () => {
    it('A. User in Workspace A cannot access Workspace B tasks (returns 404 WORKSPACE_NOT_FOUND)', async () => {
      // Create task in Workspace B
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsB.id}/projects/${projB.id}/tasks`)
        .set('Authorization', `Bearer ${tokenBUser}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Workspace B Task' });
      expect(createRes.status).toBe(201);
      const taskId = createRes.body.data.id;

      // User A attempts to list tasks in Workspace B
      const listRes = await request(app)
        .get(`/api/v1/workspaces/${wsB.id}/projects/${projB.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');
      expect(listRes.status).toBe(404);
      expect(listRes.body.error.code).toBe('WORKSPACE_NOT_FOUND');

      // User A attempts to get task in Workspace B
      const getRes = await request(app)
        .get(`/api/v1/workspaces/${wsB.id}/projects/${projB.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');
      expect(getRes.status).toBe(404);
      expect(getRes.body.error.code).toBe('WORKSPACE_NOT_FOUND');

      // User A attempts to update task in Workspace B
      const patchRes = await request(app)
        .patch(`/api/v1/workspaces/${wsB.id}/projects/${projB.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Hacked Title' });
      expect(patchRes.status).toBe(404);
      expect(patchRes.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('B. Prevents cross-workspace task ID injection (valid wsA, valid projA, but taskId from wsB)', async () => {
      // Create task in Workspace B
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsB.id}/projects/${projB.id}/tasks`)
        .set('Authorization', `Bearer ${tokenBUser}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Workspace B Task' });
      const taskBId = createRes.body.data.id;

      // Attempt to access taskBId using Workspace A / Project A1 URL
      const res = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskBId}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('TASK_NOT_FOUND');
    });
  });

  // =========================================================================
  // 2. PROJECT-LEVEL TENANT ISOLATION WITHIN SAME WORKSPACE
  // =========================================================================
  describe('Project-Level Isolation within Workspace', () => {
    it('A. Non-member of private Project A2 receives 404 PROJECT_NOT_FOUND (anti-enumeration)', async () => {
      // Create task in Project A2
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Confidential Task' });
      const taskId = createRes.body.data.id;

      // Contributor is in Workspace A, but NOT in Project A2
      const listRes = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web');
      expect(listRes.status).toBe(404);
      expect(listRes.body.error.code).toBe('PROJECT_NOT_FOUND');

      const getRes = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web');
      expect(getRes.status).toBe(404);
      expect(getRes.body.error.code).toBe('PROJECT_NOT_FOUND');

      const createAttempt = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Unauthorized Creation' });
      expect(createAttempt.status).toBe(404);
      expect(createAttempt.body.error.code).toBe('PROJECT_NOT_FOUND');

      // Other workspace member also receives 404 anti-enumeration
      const otherListRes = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOtherMember}`)
        .set('x-taskflow-client', 'web');
      expect(otherListRes.status).toBe(404);
      expect(otherListRes.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('B. Cross-project task ID swap in same workspace returns 404 TASK_NOT_FOUND', async () => {
      // Task in Proj A1
      const resA1 = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Task in Proj A1' });
      const taskA1Id = resA1.body.data.id;

      // Query via Proj A2 URL (where caller is Owner who has access to both projects)
      const res = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks/${taskA1Id}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('TASK_NOT_FOUND');
    });
  });

  // =========================================================================
  // 3. ROLE-BASED ACCESS CONTROL (RBAC) & PERMISSION CEILINGS
  // =========================================================================
  describe('RBAC & Role Permissions', () => {
    let taskReportedByOwner;
    let taskReportedByContributor;

    beforeEach(async () => {
      const res1 = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Owner Task', description: 'Desc' });
      taskReportedByOwner = res1.body.data;

      const res2 = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Contributor Task', description: 'Desc' });
      taskReportedByContributor = res2.body.data;
    });

    it('A. Project VIEWER cannot create tasks (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAViewer}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Viewer Attempt' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('B. Project VIEWER cannot update task status or metadata (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskReportedByOwner.id}`
        )
        .set('Authorization', `Bearer ${tokenAViewer}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'IN_PROGRESS' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('C. Project CONTRIBUTOR who is NOT reporter cannot edit title or description (HTTP 403)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskReportedByOwner.id}`
        )
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Unauthorized Modification' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Project CONTRIBUTOR who is NOT reporter CAN update task status (HTTP 200)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskReportedByOwner.id}`
        )
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'IN_PROGRESS' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('IN_PROGRESS');
    });

    it('E. Project CONTRIBUTOR who IS reporter CAN edit title and metadata (HTTP 200)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskReportedByContributor.id}`
        )
        .set('Authorization', `Bearer ${tokenAContributor}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'My Edited Task', priority: 'URGENT' });

      expect(res.status).toBe(200);
      expect(res.body.data.title).toBe('My Edited Task');
      expect(res.body.data.priority).toBe('URGENT');
    });

    it('F. Workspace VIEWER who is appointed Project LEAD has full management in that project', async () => {
      // Viewer is Project LEAD in Project A2
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAViewer}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Lead Task by Workspace Viewer' });

      expect(createRes.status).toBe(201);
      const taskId = createRes.body.data.id;

      const updateRes = await request(app)
        .patch(`/api/v1/workspaces/${wsA.id}/projects/${projA2.id}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenAViewer}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Updated by Lead', status: 'IN_PROGRESS' });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.status).toBe('IN_PROGRESS');
    });
  });

  // =========================================================================
  // 4. PROJECT LIFECYCLE RESTRICTIONS (ARCHIVED & COMPLETED)
  // =========================================================================
  describe('Project Lifecycle Restrictions', () => {
    let taskInA1;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Pre-lifecycle Task' });
      taskInA1 = res.body.data;
    });

    it('A. ARCHIVED project allows reads but blocks task creation and updates (HTTP 400 PROJECT_ARCHIVED)', async () => {
      // Archive Project A1
      await prisma.project.update({
        where: { id: projA1.id },
        data: { status: 'ARCHIVED' },
      });

      // Read tasks still succeeds
      const listRes = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.tasks).toHaveLength(1);

      // Create task fails
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'New Task in Archived Proj' });
      expect(createRes.status).toBe(400);
      expect(createRes.body.error.code).toBe('PROJECT_ARCHIVED');

      // Update task fails
      const patchRes = await request(app)
        .patch(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskInA1.id}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'Updated Title' });
      expect(patchRes.status).toBe(400);
      expect(patchRes.body.error.code).toBe('PROJECT_ARCHIVED');
    });

    it('B. COMPLETED project allows reads but blocks task creation and updates (HTTP 400 PROJECT_COMPLETED)', async () => {
      // Complete Project A1
      await prisma.project.update({
        where: { id: projA1.id },
        data: { status: 'COMPLETED' },
      });

      // Read tasks succeeds
      const listRes = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web');
      expect(listRes.status).toBe(200);

      // Create task fails
      const createRes = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ title: 'New Task in Completed Proj' });
      expect(createRes.status).toBe(400);
      expect(createRes.body.error.code).toBe('PROJECT_COMPLETED');

      // Update task fails
      const patchRes = await request(app)
        .patch(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks/${taskInA1.id}`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'DONE' });
      expect(patchRes.status).toBe(400);
      expect(patchRes.body.error.code).toBe('PROJECT_COMPLETED');
    });
  });

  // =========================================================================
  // 5. CSRF & AUTHENTICATION ENFORCEMENT
  // =========================================================================
  describe('CSRF & Authentication Middleware', () => {
    it('A. Rejects mutating task request without CSRF header (x-taskflow-client)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('Authorization', `Bearer ${tokenAOwner}`)
        .send({ title: 'Missing CSRF' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
    });

    it('B. Rejects unauthenticated requests with HTTP 401', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${wsA.id}/projects/${projA1.id}/tasks`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });
  });
});
