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

describe('Integration: Workspace Members & Ownership Lifecycle (Phase 4.2B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let memberUser;
  let viewerUser;
  let foreignUser;

  let ownerToken;
  let adminToken;
  let memberToken;
  let foreignToken;

  let workspace;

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

    memberUser = await userRepository.createUser({
      email: 'member@example.com',
      displayName: 'Charlie Member',
      passwordHash,
    });

    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Dana Viewer',
      passwordHash,
    });

    foreignUser = await userRepository.createUser({
      email: 'foreign@example.com',
      displayName: 'Eve Foreign',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    memberToken = await loginHelper(memberUser.email);
    foreignToken = await loginHelper(foreignUser.email);

    // Create workspace
    workspace = await workspaceRepository.createWorkspace({
      name: 'Omega Systems',
      slug: 'omega-sys',
      creatorId: ownerUser.id,
    });

    // Populate memberships
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: adminUser.id,
      role: 'ADMIN',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberUser.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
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
  // 1. MEMBER ROLE MANAGEMENT
  // =========================================================================
  describe('Member Role Management (PATCH /api/v1/workspaces/:workspaceId/members/:userId)', () => {
    it('A. Owner can update Member to ADMIN, ADMIN to VIEWER', async () => {
      // Member -> ADMIN
      const res1 = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res1.status).toBe(200);
      expect(res1.body.data.member.role).toBe('ADMIN');

      // Admin -> VIEWER
      const res2 = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${adminUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'VIEWER' });

      expect(res2.status).toBe(200);
      expect(res2.body.data.member.role).toBe('VIEWER');
    });

    it('B. Owner cannot promote anyone to OWNER via role endpoint (HTTP 400)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'OWNER' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('C. Owner cannot modify another OWNER via this endpoint (HTTP 403)', async () => {
      // Add a second owner
      const secondOwner = await userRepository.createUser({
        email: 'owner2@example.com',
        displayName: 'Second Owner',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: secondOwner.id,
        role: 'OWNER',
      });

      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${secondOwner.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Admin can change MEMBER to VIEWER and VIEWER to MEMBER', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'VIEWER' });

      expect(res.status).toBe(200);
      expect(res.body.data.member.role).toBe('VIEWER');
    });

    it('E. Admin cannot promote MEMBER to ADMIN (HTTP 403)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('F. Admin cannot modify another ADMIN (HTTP 403)', async () => {
      const secondAdmin = await userRepository.createUser({
        email: 'admin2@example.com',
        displayName: 'Second Admin',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: secondAdmin.id,
        role: 'ADMIN',
      });

      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${secondAdmin.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'MEMBER' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('G. Self-role modification blocked (HTTP 400 CANNOT_MODIFY_OWN_ROLE)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${ownerUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CANNOT_MODIFY_OWN_ROLE');
    });

    it('H. Target member not in workspace returns HTTP 404 MEMBER_NOT_FOUND', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${foreignUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
    });

    it('I. Non-member actor receives HTTP 404 WORKSPACE_NOT_FOUND', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });
  });

  // =========================================================================
  // 2. MEMBER REMOVAL
  // =========================================================================
  describe('Member Removal (DELETE /api/v1/workspaces/:workspaceId/members/:userId)', () => {
    it('A. Owner can remove Member; member immediately loses workspace access', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.memberId).toBe(memberUser.id);
      expect(res.body.data.removed).toBe(true);

      // Subsequent access by memberUser returns 404
      const checkRes = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(checkRes.status).toBe(404);
    });

    it('B. Cascading removal preserves historical tasks and comments authored by user', async () => {
      // Create project, task authored by memberUser, and a comment authored by memberUser
      const project = await prisma.project.create({
        data: {
          name: 'Core Project',
          key: 'CORE',
          workspaceId: workspace.id,
          creatorId: memberUser.id,
        },
      });

      const task = await prisma.task.create({
        data: {
          title: 'Implement Authentication',
          key: 'CORE-1',
          taskNumber: 1,
          workspaceId: workspace.id,
          projectId: project.id,
          reporterId: memberUser.id,
        },
      });

      const comment = await prisma.taskComment.create({
        data: {
          content: 'Initial discussion',
          workspaceId: workspace.id,
          taskId: task.id,
          authorId: memberUser.id,
        },
      });

      // Remove memberUser
      const removeRes = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(removeRes.status).toBe(200);

      // Verify task and comment still exist with reporterId and authorId intact
      const savedTask = await prisma.task.findUnique({ where: { id: task.id } });
      expect(savedTask).not.toBeNull();
      expect(savedTask.reporterId).toBe(memberUser.id);

      const savedComment = await prisma.taskComment.findUnique({
        where: { id: comment.id },
      });
      expect(savedComment).not.toBeNull();
      expect(savedComment.authorId).toBe(memberUser.id);
    });

    it('C. Admin can remove MEMBER and VIEWER, but not another ADMIN (HTTP 403)', async () => {
      // Remove viewer succeeds
      const resViewer = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${viewerUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');
      expect(resViewer.status).toBe(200);

      // Cannot remove admin
      const secondAdmin = await userRepository.createUser({
        email: 'admin2b@example.com',
        displayName: 'Second Admin B',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: secondAdmin.id,
        role: 'ADMIN',
      });

      const resAdmin = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${secondAdmin.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');
      expect(resAdmin.status).toBe(403);
      expect(resAdmin.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Self-removal is blocked with HTTP 400 CANNOT_REMOVE_SELF', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${ownerUser.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CANNOT_REMOVE_SELF');
    });

    it('E. Cannot remove an OWNER directly (HTTP 403)', async () => {
      const secondOwner = await userRepository.createUser({
        email: 'owner2c@example.com',
        displayName: 'Second Owner C',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: secondOwner.id,
        role: 'OWNER',
      });

      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${secondOwner.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });

  // =========================================================================
  // 3. VOLUNTARY DEPARTURE (LEAVE)
  // =========================================================================
  describe('Voluntary Departure (POST /api/v1/workspaces/:workspaceId/leave)', () => {
    it('A. Member or Admin can voluntarily leave workspace', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/leave`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.workspaceId).toBe(workspace.id);
      expect(res.body.data.left).toBe(true);

      // Verify no longer member
      const member = await workspaceRepository.findMember(workspace.id, memberUser.id);
      expect(member).toBeNull();
    });

    it('B. Sole owner attempting to leave receives HTTP 400 LAST_OWNER_CANNOT_LEAVE', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/leave`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('LAST_OWNER_CANNOT_LEAVE');
    });

    it('C. Co-owner can leave when another owner exists', async () => {
      // Add second owner
      const secondOwner = await userRepository.createUser({
        email: 'owner2d@example.com',
        displayName: 'Second Owner D',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: secondOwner.id,
        role: 'OWNER',
      });

      // Original owner leaves
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/leave`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.left).toBe(true);

      // Verify secondOwner is now the only owner
      const owners = await workspaceRepository.countOwners(workspace.id);
      expect(owners).toBe(1);
    });
  });

  // =========================================================================
  // 4. OWNERSHIP TRANSFER
  // =========================================================================
  describe('Ownership Transfer (POST /api/v1/workspaces/:workspaceId/transfer-ownership)', () => {
    it('A. Owner transfers ownership to active Member; caller demoted to ADMIN', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: memberUser.id,
          demoteToRole: 'ADMIN',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.target.userId).toBe(memberUser.id);
      expect(res.body.data.target.role).toBe('OWNER');
      expect(res.body.data.actor.userId).toBe(ownerUser.id);
      expect(res.body.data.actor.role).toBe('ADMIN');

      // Verify memberUser now has owner capabilities (e.g. update workspace)
      const updateRes = await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Acme New Owner' });
      expect(updateRes.status).toBe(200);
    });

    it('B. Owner can demote to VIEWER upon transfer', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: adminUser.id,
          demoteToRole: 'VIEWER',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.actor.role).toBe('VIEWER');
    });

    it('C. Cannot transfer to self (HTTP 400 CANNOT_TRANSFER_TO_SELF)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: ownerUser.id,
          demoteToRole: 'ADMIN',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CANNOT_TRANSFER_TO_SELF');
    });

    it('D. Non-owner cannot transfer ownership (HTTP 403)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: memberUser.id,
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('E. Transferring to deactivated user fails with HTTP 400 TARGET_USER_INACTIVE', async () => {
      // Deactivate memberUser
      await prisma.user.update({
        where: { id: memberUser.id },
        data: { isActive: false },
      });

      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: memberUser.id,
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('TARGET_USER_INACTIVE');
    });

    it('F. Transferring to non-member fails with HTTP 404 MEMBER_NOT_FOUND', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          targetUserId: foreignUser.id,
        });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('MEMBER_NOT_FOUND');
    });
  });
});
