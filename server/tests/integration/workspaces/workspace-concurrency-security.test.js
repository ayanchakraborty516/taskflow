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
import emailService, {
  ProductionEmailProvider,
} from '../../../src/modules/auth/email.service.js';

describe('Integration: Workspace Concurrency, Invitation Security & Tenant Isolation (Phase 4.2B.1)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerA;
  let ownerB;
  let adminA;
  let memberA;
  let memberB;
  let foreignUser;

  let ownerAToken;
  let ownerBToken;
  let adminAToken;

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

    ownerA = await userRepository.createUser({
      email: 'ownerA@example.com',
      displayName: 'Alice Owner A',
      passwordHash,
    });

    ownerB = await userRepository.createUser({
      email: 'ownerB@example.com',
      displayName: 'Bob Owner B',
      passwordHash,
    });

    adminA = await userRepository.createUser({
      email: 'adminA@example.com',
      displayName: 'Charlie Admin A',
      passwordHash,
    });

    memberA = await userRepository.createUser({
      email: 'memberA@example.com',
      displayName: 'Dana Member A',
      passwordHash,
    });

    memberB = await userRepository.createUser({
      email: 'memberB@example.com',
      displayName: 'Eli Member B',
      passwordHash,
    });

    foreignUser = await userRepository.createUser({
      email: 'foreign@example.com',
      displayName: 'Fiona Foreign',
      passwordHash,
    });

    ownerAToken = await loginHelper(ownerA.email);
    ownerBToken = await loginHelper(ownerB.email);
    adminAToken = await loginHelper(adminA.email);

    // Create main workspace with Owner A
    workspace = await workspaceRepository.createWorkspace({
      name: 'Primary Workspace',
      slug: 'primary-ws',
      creatorId: ownerA.id,
    });

    // Add Owner B, Admin A, Member A, Member B
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: ownerB.id,
      role: 'OWNER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: adminA.id,
      role: 'ADMIN',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberA.id,
      role: 'MEMBER',
    });
    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: memberB.id,
      role: 'MEMBER',
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // 1. LAST OWNER CONCURRENCY
  // =========================================================================
  describe('Last Owner Concurrency', () => {
    it('A. Two owners leave simultaneously: At most one succeeds, at least one OWNER remains', async () => {
      // Both ownerA and ownerB attempt to leave concurrently
      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/leave`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web'),
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/leave`)
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('x-taskflow-client', 'web'),
      ]);

      const statuses = [resA.status, resB.status].sort();
      // Exactly one succeeds with 200, one fails with 400 LAST_OWNER_CANNOT_LEAVE
      expect(statuses).toEqual([200, 400]);

      const failedRes = resA.status === 400 ? resA : resB;
      expect(failedRes.body.error.code).toBe('LAST_OWNER_CANNOT_LEAVE');

      // Database state verification: exactly 1 OWNER remains
      const remainingOwners = await workspaceRepository.countOwners(workspace.id);
      expect(remainingOwners).toBe(1);
    });

    it('B. Ownership transfer runs while target member is being removed: Serializes safely without 0-owner state', async () => {
      // Owner A transfers ownership to Member A, while Owner B removes Member A concurrently
      const [resTransfer, resRemove] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ targetUserId: memberA.id, demoteToRole: 'ADMIN' }),
        request(app)
          .delete(`/api/v1/workspaces/${workspace.id}/members/${memberA.id}`)
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('x-taskflow-client', 'web'),
      ]);

      // Either:
      // Case 1: Transfer wins -> Member A is now OWNER, so Remove fails (cannot remove OWNER -> 403)
      // Case 2: Remove wins -> Member A is deleted, so Transfer fails (MEMBER_NOT_FOUND -> 404)
      if (resTransfer.status === 200) {
        expect(resRemove.status).toBe(403);
        expect(resRemove.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
      } else {
        expect(resTransfer.status).toBe(404);
        expect(resTransfer.body.error.code).toBe('MEMBER_NOT_FOUND');
        expect(resRemove.status).toBe(200);
      }

      // In all cases: workspace maintains valid OWNERs
      const owners = await workspaceRepository.countOwners(workspace.id);
      expect(owners).toBeGreaterThanOrEqual(1);
    });

    it('C. Two owners transfer ownership simultaneously: Serializes deterministically', async () => {
      // Owner A transfers to Member A; Owner B transfers to Member B concurrently
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ targetUserId: memberA.id, demoteToRole: 'ADMIN' }),
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('x-taskflow-client', 'web')
          .send({ targetUserId: memberB.id, demoteToRole: 'ADMIN' }),
      ]);

      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);

      // Final database state has exactly 2 owners (Member A and Member B)
      // and previous owners are now ADMINs
      const memberARole = await workspaceRepository.findMember(workspace.id, memberA.id);
      const memberBRole = await workspaceRepository.findMember(workspace.id, memberB.id);
      expect(memberARole.role).toBe('OWNER');
      expect(memberBRole.role).toBe('OWNER');

      const ownerARole = await workspaceRepository.findMember(workspace.id, ownerA.id);
      const ownerBRole = await workspaceRepository.findMember(workspace.id, ownerB.id);
      expect(ownerARole.role).toBe('ADMIN');
      expect(ownerBRole.role).toBe('ADMIN');
    });

    it('D. An owner leaves while another owner is being demoted: Zero-owner state prevented', async () => {
      // Owner A leaves while Owner B transfers ownership to Member A (Owner B demoted to ADMIN)
      const [resLeave, resTransfer] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/leave`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web'),
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/transfer-ownership`)
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('x-taskflow-client', 'web')
          .send({ targetUserId: memberA.id, demoteToRole: 'ADMIN' }),
      ]);

      // Both serialize via row locks.
      // If Leave commits first: Owner B transfers to Member A -> Member A is OWNER.
      // If Transfer commits first: Owner B demoted to ADMIN, Member A is OWNER, then Owner A leaves -> Member A is sole OWNER.
      expect(resTransfer.status).toBe(200);
      expect([200, 400]).toContain(resLeave.status);

      const ownerCount = await workspaceRepository.countOwners(workspace.id);
      expect(ownerCount).toBeGreaterThanOrEqual(1);
    });
  });

  // =========================================================================
  // 2. ROLE MUTATION RACES
  // =========================================================================
  describe('Role Mutation Races', () => {
    it('A. OWNER demotes ADMIN while ADMIN attempts to update another membership', async () => {
      const [resDemote, resAdminAction] = await Promise.all([
        request(app)
          .patch(`/api/v1/workspaces/${workspace.id}/members/${adminA.id}`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'MEMBER' }),
        request(app)
          .patch(`/api/v1/workspaces/${workspace.id}/members/${memberA.id}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'VIEWER' }),
      ]);

      expect(resDemote.status).toBe(200);
      // If Admin ran first -> 200; if Demote ran first -> Admin action rejects with 403
      expect([200, 403]).toContain(resAdminAction.status);
      if (resAdminAction.status === 403) {
        expect(resAdminAction.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
      }
    });

    it('B. OWNER removes ADMIN while ADMIN attempts to invite a user', async () => {
      const [resRemove, resInvite] = await Promise.all([
        request(app)
          .delete(`/api/v1/workspaces/${workspace.id}/members/${adminA.id}`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web'),
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/invitations`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ email: 'newcollab@example.com', role: 'MEMBER' }),
      ]);

      expect(resRemove.status).toBe(200);
      // If remove committed first -> 404 WORKSPACE_NOT_FOUND
      // If invite committed first -> 201 Created
      expect([201, 404]).toContain(resInvite.status);
      if (resInvite.status === 404) {
        expect(resInvite.body.error.code).toBe('WORKSPACE_NOT_FOUND');
      }
    });

    it('C. Two authorized administrators attempt conflicting changes to one member', async () => {
      // Add Admin B
      const adminB = await userRepository.createUser({
        email: 'adminB@example.com',
        displayName: 'Admin B',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      await workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: adminB.id,
        role: 'ADMIN',
      });
      const adminBToken = await loginHelper(adminB.email);

      // Admin A sets Member A to VIEWER, Admin B sets Member A to MEMBER concurrently
      const [resA, resB] = await Promise.all([
        request(app)
          .patch(`/api/v1/workspaces/${workspace.id}/members/${memberA.id}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'VIEWER' }),
        request(app)
          .patch(`/api/v1/workspaces/${workspace.id}/members/${memberA.id}`)
          .set('Authorization', `Bearer ${adminBToken}`)
          .set('x-taskflow-client', 'web')
          .send({ role: 'MEMBER' }),
      ]);

      // Both serialize cleanly without deadlock
      expect([200, 403]).toContain(resA.status);
      expect([200, 403]).toContain(resB.status);

      const finalMember = await workspaceRepository.findMember(workspace.id, memberA.id);
      expect(['VIEWER', 'MEMBER']).toContain(finalMember.role);
    });

    it('D. MEMBER is removed while attempting a workspace-scoped mutation (rename workspace)', async () => {
      const [resRemove, resUpdate] = await Promise.all([
        request(app)
          .delete(`/api/v1/workspaces/${workspace.id}/members/${adminA.id}`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web'),
        request(app)
          .patch(`/api/v1/workspaces/${workspace.id}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ name: 'Admin Renamed' }),
      ]);

      expect(resRemove.status).toBe(200);
      expect([200, 404]).toContain(resUpdate.status);
    });
  });

  // =========================================================================
  // 3. INVITATION RACES & REPLAY
  // =========================================================================
  describe('Invitation Races & Replay', () => {
    let rawToken;
    let invitee;
    let inviteeToken;

    beforeEach(async () => {
      invitee = await userRepository.createUser({
        email: 'race-invitee@example.com',
        displayName: 'Race Invitee',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      inviteeToken = await loginHelper(invitee.email);

      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: invitee.email, role: 'MEMBER' });

      const sent = emailService.getSentEmails();
      rawToken = sent[sent.length - 1].metadata.rawToken;
    });

    it('A. Ten simultaneous acceptance requests using one token: Exactly 1 succeeds', async () => {
      const promises = Array.from({ length: 10 }, () =>
        request(app)
          .post('/api/v1/workspaces/invitations/accept')
          .set('Authorization', `Bearer ${inviteeToken}`)
          .set('x-taskflow-client', 'web')
          .send({ token: rawToken })
      );

      const results = await Promise.all(promises);
      const statuses = results.map(r => r.status);

      const successCount = statuses.filter(s => s === 200).length;
      const rejectedCount = statuses.filter(s => s === 400 || s === 409).length;

      expect(successCount).toBe(1);
      expect(rejectedCount).toBe(9);

      // Verify user added to workspace exactly once
      const members = await prisma.workspaceMember.findMany({
        where: { workspaceId: workspace.id, userId: invitee.id },
      });
      expect(members.length).toBe(1);
    });

    it('B. Invitation acceptance versus revocation: Exactly one succeeds', async () => {
      // Find invitation ID
      const pending = await prisma.workspaceInvitation.findFirst({
        where: { email: invitee.email, status: 'PENDING' },
      });

      const [resAccept, resRevoke] = await Promise.all([
        request(app)
          .post('/api/v1/workspaces/invitations/accept')
          .set('Authorization', `Bearer ${inviteeToken}`)
          .set('x-taskflow-client', 'web')
          .send({ token: rawToken }),
        request(app)
          .delete(`/api/v1/workspaces/${workspace.id}/invitations/${pending.id}`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web'),
      ]);

      const pair = [resAccept.status, resRevoke.status];
      // Either accept succeeded (200) and revoke failed (400) OR revoke succeeded (200) and accept failed (400)
      expect([
        [200, 400],
        [400, 200],
      ]).toContainEqual(pair);
    });

    it('C. Two simultaneous invitations to the same normalized email: Exactly 1 created', async () => {
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/invitations`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ email: 'same-email@example.com', role: 'MEMBER' }),
        request(app)
          .post(`/api/v1/workspaces/${workspace.id}/invitations`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ email: 'SAME-EMAIL@example.com', role: 'MEMBER' }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Exactly 1 pending invitation in database
      const count = await prisma.workspaceInvitation.count({
        where: {
          workspaceId: workspace.id,
          email: 'same-email@example.com',
          status: 'PENDING',
        },
      });
      expect(count).toBe(1);
    });

    it('D. Valid invitation remains redeemable after inviter is demoted or removed', async () => {
      // Admin A issues an invitation to a new email
      const candidateUser = await userRepository.createUser({
        email: 'candidate@example.com',
        displayName: 'Candidate User',
        passwordHash: await passwordService.hashPassword(testPassword),
      });
      const candidateToken = await loginHelper(candidateUser.email);

      await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: candidateUser.email, role: 'MEMBER' });

      const sent = emailService.getSentEmails();
      const candRawToken = sent[sent.length - 1].metadata.rawToken;

      // Now Owner A demotes Admin A to VIEWER
      await request(app)
        .patch(`/api/v1/workspaces/${workspace.id}/members/${adminA.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'VIEWER' });

      // Candidate accepts invitation: succeeds because the invitation was validly issued and not revoked
      const acceptRes = await request(app)
        .post('/api/v1/workspaces/invitations/accept')
        .set('Authorization', `Bearer ${candidateToken}`)
        .set('x-taskflow-client', 'web')
        .send({ token: candRawToken });

      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.data.invitation.status).toBe('ACCEPTED');

      const isMember = await workspaceRepository.findMember(
        workspace.id,
        candidateUser.id
      );
      expect(isMember).not.toBeNull();
      expect(isMember.role).toBe('MEMBER');
    });
  });

  // =========================================================================
  // 4. INVITATION DELIVERY SECURITY
  // =========================================================================
  describe('Invitation Delivery Security', () => {
    it('A. Invitation persisted, delivery successful: returns emailDelivered: true', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'delivery-ok@example.com', role: 'MEMBER' });

      expect(res.status).toBe(201);
      expect(res.body.data.emailDelivered).toBe(true);
      expect(res.body.data.invitation.tokenHash).toBeUndefined();
      expect(res.body.data.invitation.rawToken).toBeUndefined();
    });

    it('B. Invitation persisted, delivery failed: returns emailDelivered: false without token leak', async () => {
      // Mock mailer to throw an error on send
      const originalSend = emailService.provider.sendMail;
      emailService.provider.sendMail = async () => {
        throw new Error('SMTP connection timed out');
      };

      try {
        const res = await request(app)
          .post(`/api/v1/workspaces/${workspace.id}/invitations`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ email: 'delivery-fail@example.com', role: 'MEMBER' });

        expect(res.status).toBe(201);
        expect(res.body.data.emailDelivered).toBe(false);
        expect(res.body.data.invitation.status).toBe('PENDING');
        expect(res.body.data.invitation.tokenHash).toBeUndefined();

        // The invitation IS persisted in DB
        const saved = await prisma.workspaceInvitation.findFirst({
          where: { email: 'delivery-fail@example.com' },
        });
        expect(saved).not.toBeNull();
        expect(saved.status).toBe('PENDING');
      } finally {
        emailService.provider.sendMail = originalSend;
      }
    });

    it('C. Production mailer unconfigured: returns emailDelivered: false', async () => {
      const originalProvider = emailService.provider;
      emailService.provider = new ProductionEmailProvider();

      try {
        const res = await request(app)
          .post(`/api/v1/workspaces/${workspace.id}/invitations`)
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('x-taskflow-client', 'web')
          .send({ email: 'prod-unconfigured@example.com', role: 'MEMBER' });

        expect(res.status).toBe(201);
        expect(res.body.data.emailDelivered).toBe(false);
      } finally {
        emailService.provider = originalProvider;
      }
    });

    it('D. Invitation DB transaction rolled back on validation error: zero emails sent', async () => {
      const sentBefore = emailService.getSentEmails().length;

      const res = await request(app)
        .post(`/api/v1/workspaces/${workspace.id}/invitations`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ email: 'invalid-role@example.com', role: 'OWNER' }); // OWNER is rejected by Zod

      expect(res.status).toBe(400);

      const sentAfter = emailService.getSentEmails().length;
      expect(sentAfter).toBe(sentBefore);
    });
  });

  // =========================================================================
  // 5. MEMBER REMOVAL CASCADES
  // =========================================================================
  describe('Member Removal Cascades & Integrity', () => {
    it('Verifies cascade deletion of memberships and assignees while preserving authored contributions', async () => {
      // 1. Create a project
      const project = await prisma.project.create({
        data: {
          name: 'Cascade Project',
          key: 'CAS',
          workspaceId: workspace.id,
          creatorId: memberA.id,
        },
      });

      // 2. Add ProjectMember
      await prisma.projectMember.create({
        data: {
          projectId: project.id,
          workspaceId: workspace.id,
          userId: memberA.id,
          role: 'CONTRIBUTOR',
        },
      });

      // 3. Create a Task authored by memberA
      const task = await prisma.task.create({
        data: {
          title: 'Cascade Task',
          key: 'CAS-1',
          taskNumber: 1,
          workspaceId: workspace.id,
          projectId: project.id,
          reporterId: memberA.id,
        },
      });

      // 4. Create TaskAssignee for memberA
      await prisma.taskAssignee.create({
        data: {
          taskId: task.id,
          workspaceId: workspace.id,
          userId: memberA.id,
        },
      });

      // 5. Create TaskComment authored by memberA
      const comment = await prisma.taskComment.create({
        data: {
          content: 'Comment by memberA',
          workspaceId: workspace.id,
          taskId: task.id,
          authorId: memberA.id,
        },
      });

      // 6. Create TaskActivity authored by memberA
      const activity = await prisma.taskActivity.create({
        data: {
          workspaceId: workspace.id,
          taskId: task.id,
          actorId: memberA.id,
          eventType: 'TASK_CREATED',
        },
      });

      // 7. Create Attachment uploaded by memberA
      const attachment = await prisma.attachment.create({
        data: {
          workspaceId: workspace.id,
          taskId: task.id,
          uploaderId: memberA.id,
          storageKey: 'cascades/file.pdf',
          fileName: 'file.pdf',
          fileSize: 1024,
          mimeType: 'application/pdf',
        },
      });

      // ACTION: Remove memberA from workspace
      const removeRes = await request(app)
        .delete(`/api/v1/workspaces/${workspace.id}/members/${memberA.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web');

      expect(removeRes.status).toBe(200);

      // VERIFICATIONS:
      // A. WorkspaceMember is deleted
      const wm = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId: memberA.id },
        },
      });
      expect(wm).toBeNull();

      // B. ProjectMember is CASCADE deleted
      const pm = await prisma.projectMember.findFirst({
        where: { workspaceId: workspace.id, userId: memberA.id },
      });
      expect(pm).toBeNull();

      // C. TaskAssignee is CASCADE deleted
      const ta = await prisma.taskAssignee.findFirst({
        where: { workspaceId: workspace.id, userId: memberA.id },
      });
      expect(ta).toBeNull();

      // D. Authored items are PRESERVED with foreign keys intact:
      const savedProject = await prisma.project.findUnique({
        where: { id: project.id },
      });
      expect(savedProject).not.toBeNull();
      expect(savedProject.creatorId).toBe(memberA.id);

      const savedTask = await prisma.task.findUnique({ where: { id: task.id } });
      expect(savedTask).not.toBeNull();
      expect(savedTask.reporterId).toBe(memberA.id);

      const savedComment = await prisma.taskComment.findUnique({
        where: { id: comment.id },
      });
      expect(savedComment).not.toBeNull();
      expect(savedComment.authorId).toBe(memberA.id);

      const savedActivity = await prisma.taskActivity.findUnique({
        where: { id: activity.id },
      });
      expect(savedActivity).not.toBeNull();
      expect(savedActivity.actorId).toBe(memberA.id);

      const savedAttachment = await prisma.attachment.findUnique({
        where: { id: attachment.id },
      });
      expect(savedAttachment).not.toBeNull();
      expect(savedAttachment.uploaderId).toBe(memberA.id);
    });
  });

  // =========================================================================
  // 6. TENANT ISOLATION TESTS
  // =========================================================================
  describe('Tenant Isolation Tests', () => {
    let workspaceB;

    beforeEach(async () => {
      workspaceB = await workspaceRepository.createWorkspace({
        name: 'Workspace Bravo',
        slug: 'workspace-bravo',
        creatorId: foreignUser.id,
      });

      // Add a pending invitation in Workspace B
      await workspaceRepository.createInvitation({
        workspaceId: workspaceB.id,
        email: 'bravo-invite@example.com',
        role: 'MEMBER',
        tokenHash: 'bravotokenhash123',
        inviterId: foreignUser.id,
        expiresAt: new Date(Date.now() + 86400000),
      });
    });

    it('A. Workspace A users cannot list private invitations in Workspace B (HTTP 404)', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspaceB.id}/invitations`)
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('B. Workspace A users cannot revoke invitations in Workspace B (HTTP 404)', async () => {
      const bInvite = await prisma.workspaceInvitation.findFirst({
        where: { workspaceId: workspaceB.id },
      });

      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspaceB.id}/invitations/${bInvite.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('C. Workspace A users cannot promote members in Workspace B (HTTP 404)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${workspaceB.id}/members/${foreignUser.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('D. Workspace A users cannot remove members in Workspace B (HTTP 404)', async () => {
      const res = await request(app)
        .delete(`/api/v1/workspaces/${workspaceB.id}/members/${foreignUser.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('E. Workspace A users cannot transfer ownership in Workspace B (HTTP 404)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${workspaceB.id}/transfer-ownership`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('x-taskflow-client', 'web')
        .send({ targetUserId: foreignUser.id });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('F. Workspace A users cannot read member records in Workspace B (HTTP 404)', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspaceB.id}/members`)
        .set('Authorization', `Bearer ${ownerAToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });
  });
});
