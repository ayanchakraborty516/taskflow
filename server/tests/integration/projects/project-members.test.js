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

describe('Integration: Project Membership, Roles & Lifecycle Backend (Phase 5.2B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let leadUser;
  let contributorUser;
  let viewerUser;
  let nonMemberUser;
  let foreignUser;
  let inactiveUser;

  let ownerToken;
  let adminToken;
  let leadToken;
  let contributorToken;
  let viewerToken;
  let nonMemberToken;
  let foreignToken;

  let ws1;
  let ws2;
  let project1;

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

    // 1. Create Users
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
      displayName: 'Charlie Lead',
      passwordHash,
    });

    contributorUser = await userRepository.createUser({
      email: 'contrib@example.com',
      displayName: 'Diana Contrib',
      passwordHash,
    });

    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Evan Viewer',
      passwordHash,
    });

    nonMemberUser = await userRepository.createUser({
      email: 'nonmember@example.com',
      displayName: 'Fiona NonMember',
      passwordHash,
    });

    foreignUser = await userRepository.createUser({
      email: 'foreign@example.com',
      displayName: 'George Foreign',
      passwordHash,
    });

    inactiveUser = await userRepository.createUser({
      email: 'inactive@example.com',
      displayName: 'Hannah Inactive',
      passwordHash,
    });
    // Deactivate user directly in db
    await prisma.user.update({
      where: { id: inactiveUser.id },
      data: { isActive: false, deactivatedAt: new Date() },
    });

    // 2. Tokens
    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    leadToken = await loginHelper(leadUser.email);
    contributorToken = await loginHelper(contributorUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    nonMemberToken = await loginHelper(nonMemberUser.email);
    foreignToken = await loginHelper(foreignUser.email);

    // 3. Workspaces
    ws1 = await workspaceRepository.createWorkspace({
      name: 'Alpha Workspace',
      slug: 'alpha-ws',
      creatorId: ownerUser.id,
    });

    // Add members to ws1
    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: adminUser.id,
      role: 'ADMIN',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: leadUser.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: contributorUser.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: nonMemberUser.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: inactiveUser.id,
      role: 'MEMBER',
    });

    ws2 = await workspaceRepository.createWorkspace({
      name: 'Foreign Workspace',
      slug: 'foreign-ws',
      creatorId: foreignUser.id,
    });

    // 4. Create Project in ws1 with leadUser as creator (and initial LEAD)
    project1 = await projectRepository.createProject({
      workspaceId: ws1.id,
      name: 'Alpha Project',
      key: 'ALPHA',
      description: 'Alpha primary project',
      creatorId: leadUser.id,
    });

    // Add contributorUser as CONTRIBUTOR
    await projectRepository.addMember({
      workspaceId: ws1.id,
      projectId: project1.id,
      userId: contributorUser.id,
      role: 'CONTRIBUTOR',
    });

    // Add viewerUser as VIEWER
    await projectRepository.addMember({
      workspaceId: ws1.id,
      projectId: project1.id,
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
  // 1. LIST PROJECT MEMBERS (GET /:projectId/members)
  // =========================================================================
  describe('List Project Members (GET /api/v1/workspaces/:workspaceId/projects/:projectId/members)', () => {
    it('A. Project LEAD can list members and sees pagination and user details', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.members).toBeInstanceOf(Array);
      expect(res.body.data.members.length).toBe(3);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 50,
        total: 3,
        totalPages: 1,
      });

      // Verify DTO shape and no sensitive password hash
      const leadMember = res.body.data.members.find(m => m.userId === leadUser.id);
      expect(leadMember).toBeDefined();
      expect(leadMember.role).toBe('LEAD');
      expect(leadMember.displayName).toBe('Charlie Lead');
      expect(leadMember.email).toBe('lead@example.com');
      expect(leadMember.passwordHash).toBeUndefined();
    });

    it('B. Project CONTRIBUTOR and VIEWER can list members', async () => {
      const resContrib = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');
      expect(resContrib.status).toBe(200);
      expect(resContrib.body.data.members.length).toBe(3);

      const resViewer = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web');
      expect(resViewer.status).toBe(200);
      expect(resViewer.body.data.members.length).toBe(3);
    });

    it('C. Workspace OWNER and ADMIN can list project members even if not explicitly assigned', async () => {
      const resOwner = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');
      expect(resOwner.status).toBe(200);
      expect(resOwner.body.data.members.length).toBe(3);

      const resAdmin = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');
      expect(resAdmin.status).toBe(200);
      expect(resAdmin.body.data.members.length).toBe(3);
    });

    it('D. Non-project workspace member receives 404 anti-enumeration when listing members', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${nonMemberToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('E. Pagination parameters (page, limit) are strictly respected', async () => {
      const res = await request(app)
        .get(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members?page=1&limit=2`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.members.length).toBe(2);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('F. Cross-tenant member listing fails with 404 isolation', async () => {
      // Foreign user accesses ws1 project via ws1 route
      const res1 = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web');
      expect(res1.status).toBe(404);

      // Foreign user accesses ws1 project via foreign ws2 route
      const res2 = await request(app)
        .get(`/api/v1/workspaces/${ws2.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web');
      expect(res2.status).toBe(404);
      expect(res2.body.error.code).toBe('PROJECT_NOT_FOUND');
    });
  });

  // =========================================================================
  // 2. ADD PROJECT MEMBER (POST /:projectId/members)
  // =========================================================================
  describe('Add Project Member (POST /api/v1/workspaces/:workspaceId/projects/:projectId/members)', () => {
    it('A. Project LEAD can add a workspace member as CONTRIBUTOR', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: nonMemberUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.userId).toBe(nonMemberUser.id);
      expect(res.body.data.role).toBe('CONTRIBUTOR');
      expect(res.body.data.displayName).toBe('Fiona NonMember');

      // Verify in DB
      const inDb = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: nonMemberUser.id,
          },
        },
      });
      expect(inDb).not.toBeNull();
      expect(inDb.role).toBe('CONTRIBUTOR');
    });

    it('B. Workspace ADMIN can add a member without being in the project (Policy B)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: nonMemberUser.id,
          role: 'VIEWER',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.role).toBe('VIEWER');
    });

    it('C. Project CONTRIBUTOR cannot add members (403 forbidden)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: nonMemberUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Adding a user who is not a member of the workspace fails with 404', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: foreignUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
    });

    it('E. Adding an inactive user fails with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: inactiveUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('TARGET_USER_INACTIVE');
    });

    it('F. Adding an already existing member fails with 409 conflict', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: contributorUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PROJECT_MEMBER_EXISTS');
    });
  });

  // =========================================================================
  // 3. UPDATE MEMBER ROLE (PATCH /:projectId/members/:userId)
  // =========================================================================
  describe('Update Project Member Role (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId)', () => {
    it('A. Project LEAD promotes CONTRIBUTOR to LEAD', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          role: 'LEAD',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.role).toBe('LEAD');

      const inDb = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(inDb.role).toBe('LEAD');
    });

    it('B. Workspace ADMIN can change roles as an administrative override (Policy B)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${viewerUser.id}`
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          role: 'CONTRIBUTOR',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.role).toBe('CONTRIBUTOR');
    });

    it('C. CONTRIBUTOR cannot change roles (403 forbidden)', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${viewerUser.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          role: 'LEAD',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Updating role of non-member returns 404', async () => {
      const res = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${nonMemberUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          role: 'LEAD',
        });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
    });
  });

  // =========================================================================
  // 4. REMOVE PROJECT MEMBER (DELETE /:projectId/members/:userId)
  // =========================================================================
  describe('Remove Project Member (DELETE /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId)', () => {
    it('A. Project LEAD removes member and project-scoped task assignments are purged', async () => {
      // Create a task and assign contributorUser
      const task = await prisma.task.create({
        data: {
          workspaceId: ws1.id,
          projectId: project1.id,
          taskNumber: 1,
          key: 'ALPHA-1',
          title: 'Initial Task',
          reporterId: leadUser.id,
        },
      });

      await prisma.taskAssignee.create({
        data: {
          workspaceId: ws1.id,
          taskId: task.id,
          userId: contributorUser.id,
        },
      });

      // Verify task assignment exists before removal
      const preAssignee = await prisma.taskAssignee.findUnique({
        where: {
          taskId_userId: {
            taskId: task.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(preAssignee).not.toBeNull();

      // Project LEAD removes contributorUser
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.removedUserId).toBe(contributorUser.id);

      // Verify project membership is deleted
      const postMember = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(postMember).toBeNull();

      // Verify task assignment is purged
      const postAssignee = await prisma.taskAssignee.findUnique({
        where: {
          taskId_userId: {
            taskId: task.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(postAssignee).toBeNull();

      // Verify user remains in workspace_members!
      const wsMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: ws1.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(wsMember).not.toBeNull();
    });

    it('B. Workspace OWNER can remove member (administrative override)', async () => {
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${viewerUser.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.removedUserId).toBe(viewerUser.id);
    });

    it('C. CONTRIBUTOR cannot remove members (403 forbidden)', async () => {
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${viewerUser.id}`
        )
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Removing non-member returns 404', async () => {
      const res = await request(app)
        .delete(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${nonMemberUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
    });
  });

  // =========================================================================
  // 5. LEAVE PROJECT (POST /:projectId/leave)
  // =========================================================================
  describe('Leave Project (POST /api/v1/workspaces/:workspaceId/projects/:projectId/leave)', () => {
    it('A. CONTRIBUTOR leaves project voluntarily and task assignments are purged', async () => {
      // Create a task and assign contributorUser
      const task = await prisma.task.create({
        data: {
          workspaceId: ws1.id,
          projectId: project1.id,
          taskNumber: 2,
          key: 'ALPHA-2',
          title: 'Contrib Task',
          reporterId: leadUser.id,
        },
      });

      await prisma.taskAssignee.create({
        data: {
          workspaceId: ws1.id,
          taskId: task.id,
          userId: contributorUser.id,
        },
      });

      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toBe('Successfully left the project');

      // Verify project membership is deleted
      const member = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(member).toBeNull();

      // Verify task assignment is deleted
      const assignee = await prisma.taskAssignee.findUnique({
        where: {
          taskId_userId: {
            taskId: task.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(assignee).toBeNull();
    });

    it('B. Sole LEAD leaves project: under Policy B project remains intact and recoverable', async () => {
      // Lead leaves project
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);

      // Verify project still exists in DB
      const projInDb = await prisma.project.findUnique({
        where: { id: project1.id },
      });
      expect(projInDb).not.toBeNull();
      expect(projInDb.status).toBe('ACTIVE');

      // Workspace Admin can still list project members and appoint a new LEAD
      const adminList = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');

      expect(adminList.status).toBe(200);
      expect(adminList.body.data.members.length).toBe(2); // contributor and viewer remain
    });

    it('C. Non-member leaving project returns 404', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/leave`)
        .set('Authorization', `Bearer ${nonMemberToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });
  });

  // =========================================================================
  // 6. POLICY B — WORKSPACE ADMINISTRATIVE RECOVERY
  // =========================================================================
  describe('Policy B: Workspace Administrative Recovery', () => {
    it('Workspace OWNER recovers a leadless project by appointing a new LEAD', async () => {
      // 1. Remove sole lead from project
      await prisma.projectMember.delete({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: leadUser.id,
          },
        },
      });

      // Confirm 0 leads
      const leads = await prisma.projectMember.count({
        where: { projectId: project1.id, role: 'LEAD' },
      });
      expect(leads).toBe(0);

      // 2. Workspace Owner promotes contributorUser to LEAD
      const promoteRes = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' });

      expect(promoteRes.status).toBe(200);
      expect(promoteRes.body.data.role).toBe('LEAD');

      // 3. The new LEAD can now exercise full LEAD capabilities (e.g. add new member)
      const addRes = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          userId: nonMemberUser.id,
          role: 'CONTRIBUTOR',
        });

      expect(addRes.status).toBe(201);
      expect(addRes.body.data.role).toBe('CONTRIBUTOR');
    });
  });

  // =========================================================================
  // 7. PROJECT STATUS & LIFECYCLE (PATCH /:projectId/status)
  // =========================================================================
  describe('Project Lifecycle & Status Transitions (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/status)', () => {
    it('A. Project LEAD can archive project', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ARCHIVED' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ARCHIVED');

      const inDb = await prisma.project.findUnique({ where: { id: project1.id } });
      expect(inDb.status).toBe('ARCHIVED');
    });

    it('B. Once ARCHIVED, membership additions, updates, and removals are rejected', async () => {
      // Set to ARCHIVED
      await prisma.project.update({
        where: { id: project1.id },
        data: { status: 'ARCHIVED' },
      });

      // 1. Add member rejected
      const addRes = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: nonMemberUser.id, role: 'CONTRIBUTOR' });
      expect(addRes.status).toBe(400);
      expect(addRes.body.error.code).toBe('PROJECT_ARCHIVED');

      // 2. Role update rejected
      const roleRes = await request(app)
        .patch(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'LEAD' });
      expect(roleRes.status).toBe(400);
      expect(roleRes.body.error.code).toBe('PROJECT_ARCHIVED');

      // 3. Member removal rejected
      const remRes = await request(app)
        .delete(
          `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
        )
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web');
      expect(remRes.status).toBe(400);
      expect(remRes.body.error.code).toBe('PROJECT_ARCHIVED');
    });

    it('C. Reactivating from ARCHIVED to ACTIVE restores membership operations', async () => {
      await prisma.project.update({
        where: { id: project1.id },
        data: { status: 'ARCHIVED' },
      });

      // Reactivate to ACTIVE by Workspace Admin
      const reactivateRes = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ACTIVE' });

      expect(reactivateRes.status).toBe(200);
      expect(reactivateRes.body.data.status).toBe('ACTIVE');

      // Now add member succeeds
      const addRes = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: nonMemberUser.id, role: 'CONTRIBUTOR' });

      expect(addRes.status).toBe(201);
    });

    it('D. CONTRIBUTOR cannot change project status (403)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'COMPLETED' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('E. Idempotent status update succeeds with 200', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/status`)
        .set('Authorization', `Bearer ${leadToken}`)
        .set('x-taskflow-client', 'web')
        .send({ status: 'ACTIVE' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ACTIVE');
    });
  });

  // =========================================================================
  // 8. CONCURRENCY & DETERMINISTIC LOCKING
  // =========================================================================
  describe('Concurrency & Deterministic Locking', () => {
    it('A. Parallel member additions on same project execute without deadlocks', async () => {
      // Create another workspace member
      const extraUser = await userRepository.createUser({
        email: 'extra@example.com',
        displayName: 'Extra User',
        passwordHash: await passwordService.hashPassword(testPassword),
      });

      await workspaceRepository.addMember({
        workspaceId: ws1.id,
        userId: extraUser.id,
        role: 'MEMBER',
      });

      // Concurrently add nonMemberUser and extraUser
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
          .set('Authorization', `Bearer ${leadToken}`)
          .set('x-taskflow-client', 'web')
          .send({ userId: nonMemberUser.id, role: 'CONTRIBUTOR' }),
        request(app)
          .post(`/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members`)
          .set('Authorization', `Bearer ${leadToken}`)
          .set('x-taskflow-client', 'web')
          .send({ userId: extraUser.id, role: 'VIEWER' }),
      ]);

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);

      const count = await prisma.projectMember.count({
        where: { projectId: project1.id },
      });
      expect(count).toBe(5); // lead, contributor, viewer, nonMember, extra
    });

    it('B. Parallel conflicting role updates complete deterministically', async () => {
      const results = await Promise.all([
        request(app)
          .patch(
            `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
          )
          .set('Authorization', `Bearer ${leadToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'LEAD' }),
        request(app)
          .patch(
            `/api/v1/workspaces/${ws1.id}/projects/${project1.id}/members/${contributorUser.id}`
          )
          .set('Authorization', `Bearer ${adminToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'VIEWER' }),
      ]);

      expect([200, 200]).toEqual(results.map(r => r.status));
      const inDb = await prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: project1.id,
            userId: contributorUser.id,
          },
        },
      });
      expect(['LEAD', 'VIEWER']).toContain(inDb.role);
    });
  });
});
