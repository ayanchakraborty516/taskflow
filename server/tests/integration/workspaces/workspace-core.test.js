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

describe('Integration: Secure Workspace Core Backend (Phase 4.2A)', () => {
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
  let viewerToken;
  let foreignToken;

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

    // Create 5 test users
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

    // Obtain access tokens for each user
    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    memberToken = await loginHelper(memberUser.email);
    viewerToken = await loginHelper(viewerUser.email);
    foreignToken = await loginHelper(foreignUser.email);
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // WORKSPACE CREATION
  // =========================================================================
  describe('Workspace Creation (POST /api/v1/workspaces)', () => {
    it('A. Authenticated creation succeeds with HTTP 201 and standardized envelope', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Acme Engineering',
          slug: 'acme-engineering',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.workspace).toBeDefined();

      const ws = res.body.data.workspace;
      expect(ws.name).toBe('Acme Engineering');
      expect(ws.slug).toBe('acme-engineering');
      expect(ws.role).toBe('OWNER');
      expect(ws.creatorId).toBe(ownerUser.id);
      expect(ws.memberCount).toBe(1);
      expect(ws.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });

    it('B. Creator becomes OWNER atomically in the database', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Beta Core',
          slug: 'beta-core',
        });

      expect(res.status).toBe(201);
      const wsId = res.body.data.workspace.id;

      // Verify row in database
      const member = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: wsId,
            userId: ownerUser.id,
          },
        },
      });

      expect(member).not.toBeNull();
      expect(member.role).toBe('OWNER');
    });

    it('C. Unauthenticated creation rejects with HTTP 401 UNAUTHORIZED', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Ghost Team',
          slug: 'ghost-team',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('D. Duplicate slug returns HTTP 409 SLUG_ALREADY_EXISTS', async () => {
      // Create first workspace
      await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Delta Corp',
          slug: 'delta-corp',
        });

      // Second attempt with duplicate slug
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Delta Corp 2',
          slug: 'delta-corp',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('SLUG_ALREADY_EXISTS');
    });

    it('E. Invalid slug rejects with HTTP 400 VALIDATION_ERROR', async () => {
      const invalidSlugs = [
        'UPPERCASE',
        'has spaces',
        'has_underscore',
        '-leading-hyphen',
        'trailing-hyphen-',
        'double--hyphen',
        'ab', // < 3 chars
        'a'.repeat(49), // > 48 chars
      ];

      for (const slug of invalidSlugs) {
        const res = await request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('x-taskflow-client', 'web')
          .send({
            name: 'Valid Name',
            slug,
          });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('F. Invalid name rejects with HTTP 400 VALIDATION_ERROR', async () => {
      const invalidNames = ['', '   ', 'A'.repeat(65)];

      for (const name of invalidNames) {
        const res = await request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('x-taskflow-client', 'web')
          .send({
            name,
            slug: 'valid-slug',
          });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('G. Unknown request fields reject with HTTP 400 VALIDATION_ERROR (mass assignment guard)', async () => {
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Security Team',
          slug: 'security-team',
          role: 'ADMIN',
          creatorId: adminUser.id,
          arbitraryField: true,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('S. Concurrent slug collision handled without unhandled rejections', async () => {
      const concurrentRequests = Array.from({ length: 4 }).map(() =>
        request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('x-taskflow-client', 'web')
          .send({
            name: 'Race Workspace',
            slug: 'race-workspace',
          })
      );

      const responses = await Promise.all(concurrentRequests);
      const successes = responses.filter(r => r.status === 201);
      const conflicts = responses.filter(r => r.status === 409);

      expect(successes.length).toBe(1);
      expect(conflicts.length).toBe(3);
    });

    it('T. Database rollback on creation failure leaves no orphaned workspace', async () => {
      // Simulate an atomic transaction failure during creation by attempting duplicate membership or invalid slug
      const countBefore = await prisma.workspace.count();

      // Trigger duplicate slug failure
      await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'First WS',
          slug: 'rollback-slug',
        });

      // Second fails
      const res = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Second WS',
          slug: 'rollback-slug',
        });

      expect(res.status).toBe(409);

      // Verify exactly one workspace was created, not two
      const countAfter = await prisma.workspace.count();
      expect(countAfter).toBe(countBefore + 1);
    });
  });

  // =========================================================================
  // LIST USER WORKSPACES
  // =========================================================================
  describe('List User Workspaces (GET /api/v1/workspaces)', () => {
    it('H. List returns only owned/member workspaces and excludes unassociated workspaces', async () => {
      // Owner creates Workspace 1
      const res1 = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Alpha Workspace', slug: 'alpha-ws' });
      const ws1Id = res1.body.data.workspace.id;

      // Foreign user creates Workspace 2
      await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Secret Workspace', slug: 'secret-ws' });

      // Add adminUser to Workspace 1 as ADMIN
      await workspaceRepository.addMember({
        workspaceId: ws1Id,
        userId: adminUser.id,
        role: 'ADMIN',
      });

      // Owner queries list: should see only Alpha Workspace
      const ownerListRes = await request(app)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(ownerListRes.status).toBe(200);
      expect(ownerListRes.body.success).toBe(true);
      expect(ownerListRes.body.data.workspaces.length).toBe(1);
      expect(ownerListRes.body.data.workspaces[0].slug).toBe('alpha-ws');
      expect(ownerListRes.body.data.workspaces[0].role).toBe('OWNER');

      // Admin queries list: should see Alpha Workspace as ADMIN
      const adminListRes = await request(app)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(adminListRes.status).toBe(200);
      expect(adminListRes.body.data.workspaces.length).toBe(1);
      expect(adminListRes.body.data.workspaces[0].slug).toBe('alpha-ws');
      expect(adminListRes.body.data.workspaces[0].role).toBe('ADMIN');

      // MemberUser has no workspaces: should see empty array
      const memberListRes = await request(app)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${memberToken}`);

      expect(memberListRes.status).toBe(200);
      expect(memberListRes.body.data.workspaces.length).toBe(0);
    });
  });

  // =========================================================================
  // WORKSPACE DETAILS & RBAC
  // =========================================================================
  describe('Workspace Details & Authorization (GET /api/v1/workspaces/:workspaceId)', () => {
    let testWs;

    beforeEach(async () => {
      // Create a shared workspace with all roles
      testWs = await workspaceRepository.createWorkspace({
        name: 'Shared HQ',
        slug: 'shared-hq',
        creatorId: ownerUser.id,
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: adminUser.id,
        role: 'ADMIN',
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: memberUser.id,
        role: 'MEMBER',
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: viewerUser.id,
        role: 'VIEWER',
      });
    });

    it('returns workspace details for OWNER, ADMIN, MEMBER, and VIEWER with correct role', async () => {
      for (const [token, expectedRole] of [
        [ownerToken, 'OWNER'],
        [adminToken, 'ADMIN'],
        [memberToken, 'MEMBER'],
        [viewerToken, 'VIEWER'],
      ]) {
        const res = await request(app)
          .get(`/api/v1/workspaces/${testWs.id}`)
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.workspace.id).toBe(testWs.id);
        expect(res.body.data.workspace.role).toBe(expectedRole);
        expect(res.body.data.workspace.memberCount).toBe(4);
      }
    });

    it('I. Non-member receives HTTP 404 WORKSPACE_NOT_FOUND when requesting workspace details', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${foreignToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
      expect(res.body.data).toBeUndefined();
    });

    it('returns HTTP 404 for non-existent workspace UUID', async () => {
      const fakeUuid = '00000000-0000-0000-0000-000000000000';
      const res = await request(app)
        .get(`/api/v1/workspaces/${fakeUuid}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('returns HTTP 400 VALIDATION_ERROR for malformed workspace UUID', async () => {
      const res = await request(app)
        .get('/api/v1/workspaces/not-a-valid-uuid')
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  // =========================================================================
  // UPDATE WORKSPACE METADATA
  // =========================================================================
  describe('Update Workspace Metadata (PATCH /api/v1/workspaces/:workspaceId)', () => {
    let testWs;

    beforeEach(async () => {
      testWs = await workspaceRepository.createWorkspace({
        name: 'Initial Name',
        slug: 'initial-name',
        creatorId: ownerUser.id,
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: adminUser.id,
        role: 'ADMIN',
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: memberUser.id,
        role: 'MEMBER',
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: viewerUser.id,
        role: 'VIEWER',
      });
    });

    it('L. OWNER may update workspace metadata (HTTP 200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Owner Updated Name' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.workspace.name).toBe('Owner Updated Name');

      // Verify in DB
      const inDb = await prisma.workspace.findUnique({ where: { id: testWs.id } });
      expect(inDb.name).toBe('Owner Updated Name');
    });

    it('M. ADMIN may update workspace metadata (HTTP 200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Admin Updated Name' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.workspace.name).toBe('Admin Updated Name');
    });

    it('N. MEMBER cannot update metadata (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Hacked by Member' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

      // DB remains unmodified
      const inDb = await prisma.workspace.findUnique({ where: { id: testWs.id } });
      expect(inDb.name).toBe('Initial Name');
    });

    it('O. VIEWER cannot update metadata (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Hacked by Viewer' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('J. Non-member receives HTTP 404 WORKSPACE_NOT_FOUND when attempting update', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Hacked by Foreign' });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('P. Mass assignment rejected (slug, creatorId, role in PATCH rejected with 400)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${testWs.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Renamed',
          slug: 'new-unauthorized-slug',
          creatorId: foreignUser.id,
          role: 'ADMIN',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');

      // Slug in DB untouched
      const inDb = await prisma.workspace.findUnique({ where: { id: testWs.id } });
      expect(inDb.slug).toBe('initial-name');
    });
  });

  // =========================================================================
  // LIST MEMBERS & SECURITY SANITIZATION
  // =========================================================================
  describe('List Workspace Members (GET /api/v1/workspaces/:workspaceId/members)', () => {
    let testWs;

    beforeEach(async () => {
      testWs = await workspaceRepository.createWorkspace({
        name: 'Team Beta',
        slug: 'team-beta',
        creatorId: ownerUser.id,
      });

      await workspaceRepository.addMember({
        workspaceId: testWs.id,
        userId: adminUser.id,
        role: 'ADMIN',
      });
    });

    it('returns sanitized member DTOs in deterministic order', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${testWs.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.members.length).toBe(2);

      const ownerMember = res.body.data.members[0];
      expect(ownerMember.displayName).toBe('Alice Owner');
      expect(ownerMember.email).toBe('owner@example.com');
      expect(ownerMember.role).toBe('OWNER');
      expect(ownerMember.joinedAt).toBeDefined();

      const adminMember = res.body.data.members[1];
      expect(adminMember.displayName).toBe('Bob Admin');
      expect(adminMember.email).toBe('admin@example.com');
      expect(adminMember.role).toBe('ADMIN');
    });

    it('R. DTOs do not expose secrets (no passwordHash, refreshTokenHash, tokens, or session IDs)', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${testWs.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      const members = res.body.data.members;

      for (const m of members) {
        expect(m.passwordHash).toBeUndefined();
        expect(m.password_hash).toBeUndefined();
        expect(m.refreshTokenHash).toBeUndefined();
        expect(m.tokenHash).toBeUndefined();
        expect(m.sessionId).toBeUndefined();
        expect(m.sessions).toBeUndefined();
      }
    });

    it('K. Non-member receives HTTP 404 WORKSPACE_NOT_FOUND when attempting to list members', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${testWs.id}/members`)
        .set('Authorization', `Bearer ${foreignToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
      expect(res.body.data).toBeUndefined();
    });
  });

  // =========================================================================
  // DEACTIVATED ACCOUNT ENFORCEMENT
  // =========================================================================
  describe('Deactivated Account Enforcement', () => {
    it('Q. Deactivated account rejected across all workspace endpoints', async () => {
      const ws = await workspaceRepository.createWorkspace({
        name: 'Deactivation WS',
        slug: 'deact-ws',
        creatorId: ownerUser.id,
      });

      // Deactivate owner user directly in database
      await prisma.user.update({
        where: { id: ownerUser.id },
        data: { isActive: false, deactivatedAt: new Date() },
      });

      // 1. Creation attempt
      const createRes = await request(app)
        .post('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'New WS', slug: 'new-ws' });
      expect(createRes.status).toBe(403);
      expect(createRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      // 2. Read attempt
      const readRes = await request(app)
        .get(`/api/v1/workspaces/${ws.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(readRes.status).toBe(403);
      expect(readRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      // 3. List attempt
      const listRes = await request(app)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listRes.status).toBe(403);
      expect(listRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      // 4. Update attempt
      const updateRes = await request(app)
        .patch(`/api/v1/workspaces/${ws.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Updated' });
      expect(updateRes.status).toBe(403);
      expect(updateRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      // 5. Members list attempt
      const membersRes = await request(app)
        .get(`/api/v1/workspaces/${ws.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(membersRes.status).toBe(403);
      expect(membersRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });
  });
});
