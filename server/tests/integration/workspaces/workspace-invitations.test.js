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
import emailService from '../../../src/modules/auth/email.service.js';

describe('Integration: Workspace Invitations Lifecycle (Phase 4.2B)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let memberUser;
  let viewerUser;
  let foreignUser;
  let inviteeUser;

  let ownerToken;
  let adminToken;
  let memberToken;
  let viewerToken;
  let foreignToken;
  let inviteeToken;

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
    emailService.clearSentEmails();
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

    inviteeUser = await userRepository.createUser({
      email: 'invitee@example.com',
      displayName: 'Frank Invitee',
      passwordHash,
    });

    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    memberToken = await loginHelper(memberUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    foreignToken = await loginHelper(foreignUser.email);
    inviteeToken = await loginHelper(inviteeUser.email);

    // Create workspace with owner
    workspace = await workspaceRepository.createWorkspace({
      name: 'Acme Engineering',
      slug: 'acme-eng',
      creatorId: ownerUser.id,
    });

    // Add admin, member, viewer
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
  // 1. INVITATION ISSUANCE
  // =========================================================================
  describe('Invitation Issuance (POST /api/v1/workspaces/:workspaceId/invitations)', () => {
    it('A. Owner can invite new user as MEMBER, returns 201 with sanitized DTO', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: 'newuser@example.com',
          role: 'MEMBER',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const inv = res.body.data.invitation;
      expect(inv.id).toBeDefined();
      expect(inv.workspaceId).toBe(workspace.id);
      expect(inv.email).toBe('newuser@example.com');
      expect(inv.role).toBe('MEMBER');
      expect(inv.status).toBe('PENDING');
      expect(inv.tokenHash).toBeUndefined();
      expect(inv.rawToken).toBeUndefined();

      // Check email dispatch
      const sent = emailService.getSentEmails();
      expect(sent.length).toBe(1);
      expect(sent[0].to).toBe('newuser@example.com');
      expect(sent[0].metadata.type).toBe('WORKSPACE_INVITATION');
      expect(sent[0].metadata.rawToken).toBeDefined();
    });

    it('B. Owner can invite new user as ADMIN', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: 'newadmin@example.com',
          role: 'ADMIN',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.invitation.role).toBe('ADMIN');
    });

    it('C. Admin can invite new user as MEMBER or VIEWER', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: 'viewer-invite@example.com',
          role: 'VIEWER',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.invitation.role).toBe('VIEWER');
    });

    it('D. Admin cannot invite new user as ADMIN (HTTP 403)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: 'anotheradmin@example.com',
          role: 'ADMIN',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('E. Cannot invite anyone with role OWNER (HTTP 400)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: 'co-owner@example.com',
          role: 'OWNER',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('F. Member and Viewer cannot invite anyone (HTTP 403)', async () => {
      const resMember = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'some@example.com', role: 'MEMBER' });
      expect(resMember.status).toBe(403);

      const resViewer = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'some@example.com', role: 'VIEWER' });
      expect(resViewer.status).toBe(403);
    });

    it('G. Non-member receives HTTP 404 WORKSPACE_NOT_FOUND', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'target@example.com', role: 'MEMBER' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('H. Email is trimmed and normalized to lowercase', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: '  MixedCaseUser@Example.COM  ',
          role: 'MEMBER',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.invitation.email).toBe('mixedcaseuser@example.com');
    });

    it('I. Cannot invite an existing workspace member (HTTP 409 ALREADY_MEMBER)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          email: memberUser.email,
          role: 'MEMBER',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ALREADY_MEMBER');
    });

    it('J. Duplicate pending invitation returns HTTP 409 INVITATION_ALREADY_EXISTS', async () => {
      // First invite
      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'dup@example.com', role: 'MEMBER' });

      // Duplicate invite
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'dup@example.com', role: 'MEMBER' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVITATION_ALREADY_EXISTS');
    });

    it('K. Replaces expired pending invitation seamlessly', async () => {
      // Create an expired invitation directly in DB
      await prisma.workspaceInvitation.create({
        data: {
          workspaceId: workspace.id,
          email: 'expired-target@example.com',
          role: 'MEMBER',
          tokenHash: 'someexpiredhash',
          inviterId: ownerUser.id,
          status: 'PENDING',
          expiresAt: new Date(Date.now() - 10000), // In past
        },
      });

      // Issuing new invite for this email should expire previous one and succeed
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'expired-target@example.com', role: 'ADMIN' });

      expect(res.status).toBe(201);
      expect(res.body.data.invitation.status).toBe('PENDING');
      expect(res.body.data.invitation.role).toBe('ADMIN');

      // Verify old invitation status in DB is EXPIRED
      const oldInv = await prisma.workspaceInvitation.findUnique({
        where: { tokenHash: 'someexpiredhash' },
      });
      expect(oldInv.status).toBe('EXPIRED');
    });
  });

  // =========================================================================
  // 2. LISTING INVITATIONS
  // =========================================================================
  describe('Listing Invitations (GET /api/v1/workspaces/:workspaceId/invitations)', () => {
    it('A. Owner and Admin can list pending invitations without tokenHash leak', async () => {
      // Create 2 invites
      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'user1@example.com', role: 'MEMBER' });

      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'user2@example.com', role: 'VIEWER' });

      const resOwner = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(resOwner.status).toBe(200);
      expect(resOwner.body.data.invitations.length).toBe(2);
      expect(resOwner.body.data.invitations[0].tokenHash).toBeUndefined();
      expect(resOwner.body.data.invitations[0].inviter).toBeDefined();

      const resAdmin = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(resAdmin.status).toBe(200);
      expect(resAdmin.body.data.invitations.length).toBe(2);
    });

    it('B. Member and Viewer cannot list invitations (HTTP 403)', async () => {
      const resMember = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(resMember.status).toBe(403);

      const resViewer = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(resViewer.status).toBe(403);
    });

    it('C. Non-member receives HTTP 404 WORKSPACE_NOT_FOUND', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${foreignToken}`);
      expect(res.status).toBe(404);
    });
  });

  // =========================================================================
  // 3. REVOKING INVITATIONS
  // =========================================================================
  describe('Revoking Invitations (DELETE /api/v1/workspaces/:workspaceId/invitations/:invitationId)', () => {
    let memberInviteId;
    let adminInviteId;

    beforeEach(async () => {
      const res1 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'target-member@example.com', role: 'MEMBER' });
      memberInviteId = res1.body.data.invitation.id;

      const res2 = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'target-admin@example.com', role: 'ADMIN' });
      adminInviteId = res2.body.data.invitation.id;
    });

    it('A. Owner can revoke any invitation', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/invitations/${adminInviteId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.invitation.status).toBe('REVOKED');
    });

    it('B. Admin can revoke MEMBER invitation', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/invitations/${memberInviteId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(200);
      expect(res.body.data.invitation.status).toBe('REVOKED');
    });

    it('C. Admin cannot revoke ADMIN invitation (HTTP 403)', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/invitations/${adminInviteId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('D. Revoking an already REVOKED invitation fails (HTTP 400)', async () => {
      // First revoke
      await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/invitations/${memberInviteId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      // Second revoke
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/invitations/${memberInviteId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_INVITATION_STATUS');
    });
  });

  // =========================================================================
  // 4. ACCEPTING INVITATIONS
  // =========================================================================
  describe('Accepting Invitations (POST /api/v1/workspaces/invitations/accept)', () => {
    let rawToken;

    beforeEach(async () => {
      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: inviteeUser.email, role: 'MEMBER' });

      const sent = emailService.getSentEmails();
      rawToken = sent[sent.length - 1].metadata.rawToken;
    });

    it('A. Invitee accepts valid invitation and gains workspace access', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.workspace.id).toBe(workspace.id);
      expect(res.body.data.invitation.status).toBe('ACCEPTED');

      // Invitee can now access workspace
      const wsRes = await request(app)
        .get(`/api/v1/workspaces/${workspace.id}`)
        .set('Authorization', `Bearer ${inviteeToken}`);
      expect(wsRes.status).toBe(200);
      expect(wsRes.body.data.workspace.role).toBe('MEMBER');
    });

    it('B. Single-use guarantee: Replaying token returns HTTP 400 INVITATION_ALREADY_RESOLVED', async () => {
      // First accept
      await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      // Second accept
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVITATION_ALREADY_RESOLVED');
    });

    it('C. Email mismatch: Authenticated user with different email receives HTTP 403 EMAIL_MISMATCH', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${foreignToken}`) // foreign@example.com != invitee@example.com
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EMAIL_MISMATCH');
    });

    it('D. Expired invitation cannot be accepted (HTTP 400 INVITATION_EXPIRED)', async () => {
      // Expire the invitation in DB
      await prisma.workspaceInvitation.updateMany({
        where: { email: inviteeUser.email },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const res = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVITATION_EXPIRED');
    });

    it('E. Non-existent token returns HTTP 404 INVITATION_NOT_FOUND', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          token: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('INVITATION_NOT_FOUND');
    });

    it('F. Concurrent acceptance race condition: Exactly 1 succeeds, 1 rejected', async () => {
      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/v1/workspaces/invitations/accept')
          .set('Authorization', `Bearer ${inviteeToken}`)
          .set('x-taskflow-client', 'web')
          .send({ token: rawToken }),
        request(app)
          .post('/api/v1/workspaces/invitations/accept')
          .set('Authorization', `Bearer ${inviteeToken}`)
          .set('x-taskflow-client', 'web')
          .send({ token: rawToken }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses[0]).toBe(200);
      expect([400, 409]).toContain(statuses[1]);
    });
  });

  // =========================================================================
  // 5. DECLINING INVITATIONS
  // =========================================================================
  describe('Declining Invitations (POST /api/v1/workspaces/invitations/decline)', () => {
    let rawToken;

    beforeEach(async () => {
      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: inviteeUser.email, role: 'MEMBER' });

      const sent = emailService.getSentEmails();
      rawToken = sent[sent.length - 1].metadata.rawToken;
    });

    it('A. Invitee can decline invitation without becoming member', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/decline')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.body.data.invitation.status).toBe('DECLINED');

      // Verify invitee is NOT a member of workspace
      const member = await workspaceRepository.findMember(workspace.id, inviteeUser.id);
      expect(member).toBeNull();
    });

    it('B. Replaying decline on resolved invitation fails (HTTP 400)', async () => {
      await request(app)
        .post('/api/v1/workspaces/invitations/decline')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      const res = await request(app)
        .post('/api/v1/workspaces/invitations/decline')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVITATION_ALREADY_RESOLVED');
    });

    it('C. Email mismatch receives HTTP 403 EMAIL_MISMATCH', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces/invitations/decline')
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: rawToken });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EMAIL_MISMATCH');
    });
  });
});
