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

describe('Integration: Secure Project Core Backend (Phase 5.2A)', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let adminUser;
  let memberUser;
  let memberUser2;
  let viewerUser;
  let foreignUser;

  let ownerToken;
  let adminToken;
  let memberToken;
  let memberToken2;
  let viewerToken;
  let foreignToken;

  let ws1;
  let ws2;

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

    // Create test users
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

    memberUser2 = await userRepository.createUser({
      email: 'member2@example.com',
      displayName: 'David Member',
      passwordHash,
    });

    viewerUser = await userRepository.createUser({
      email: 'viewer@example.com',
      displayName: 'Eve Viewer',
      passwordHash,
    });

    foreignUser = await userRepository.createUser({
      email: 'foreign@example.com',
      displayName: 'Frank Foreign',
      passwordHash,
    });

    // Obtain access tokens
    ownerToken = await loginHelper(ownerUser.email);
    adminToken = await loginHelper(adminUser.email);
    memberToken = await loginHelper(memberUser.email);
    memberToken2 = await loginHelper(memberUser2.email);
    viewerToken = await loginHelper(viewerUser.email);
    foreignToken = await loginHelper(foreignUser.email);

    // Setup Workspace 1
    ws1 = await workspaceRepository.createWorkspace({
      name: 'Primary Workspace',
      slug: 'primary-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: adminUser.id,
      role: 'ADMIN',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: memberUser.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: memberUser2.id,
      role: 'MEMBER',
    });

    await workspaceRepository.addMember({
      workspaceId: ws1.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    });

    // Setup Workspace 2
    ws2 = await workspaceRepository.createWorkspace({
      name: 'Secondary Workspace',
      slug: 'secondary-ws',
      creatorId: foreignUser.id,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  // =========================================================================
  // 1. CREATE PROJECT (POST /api/v1/workspaces/:workspaceId/projects)
  // =========================================================================
  describe('Create Project (POST /api/v1/workspaces/:workspaceId/projects)', () => {
    it('A. OWNER creates project successfully with HTTP 201', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Core Architecture',
          key: 'CORE',
          description: 'Foundational backend services',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Core Architecture');
      expect(res.body.data.key).toBe('CORE');
      expect(res.body.data.description).toBe('Foundational backend services');
      expect(res.body.data.status).toBe('ACTIVE');
      expect(res.body.data.currentUserRole).toBe('LEAD');
      expect(res.body.data.creatorId).toBe(ownerUser.id);
    });

    it('B. ADMIN creates project successfully with HTTP 201', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'DevOps Pipeline',
          key: 'DEVOPS',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.key).toBe('DEVOPS');
      expect(res.body.data.currentUserRole).toBe('LEAD');
      expect(res.body.data.creatorId).toBe(adminUser.id);
    });

    it('C. MEMBER creates project successfully with HTTP 201', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Mobile App',
          key: 'MOBILE',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.key).toBe('MOBILE');
      expect(res.body.data.currentUserRole).toBe('LEAD');
      expect(res.body.data.creatorId).toBe(memberUser.id);
    });

    it('D. VIEWER cannot create project (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Viewer Project',
          key: 'VIEW',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('E. Creator becomes LEAD atomically in database', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Frontend Modernization',
          key: 'FRONT',
        });

      expect(res.status).toBe(201);
      const projectId = res.body.data.id;

      // Verify ProjectMember record in database
      const member = await projectRepository.findMember(projectId, memberUser.id);
      expect(member).not.toBeNull();
      expect(member.role).toBe('LEAD');
      expect(member.workspaceId).toBe(ws1.id);
    });

    it('F. Project creation transaction rollback preserves clean state on failure', async () => {
      const initialCount = await prisma.project.count({ where: { workspaceId: ws1.id } });
      const initialMemberCount = await prisma.projectMember.count({
        where: { workspaceId: ws1.id },
      });

      // First creation succeeds
      await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Rollback Test', key: 'ROLL' });

      // Duplicate attempt must abort and roll back
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Rollback Test 2', key: 'ROLL' });

      expect(res.status).toBe(409);
      const afterCount = await prisma.project.count({ where: { workspaceId: ws1.id } });
      const afterMemberCount = await prisma.projectMember.count({
        where: { workspaceId: ws1.id },
      });
      expect(afterCount).toBe(initialCount + 1);
      expect(afterMemberCount).toBe(initialMemberCount + 1);
    });

    it('T. Current membership revalidated for writes (demotion to VIEWER blocks creation)', async () => {
      // Demote memberUser in database directly to VIEWER
      await prisma.workspaceMember.update({
        where: {
          workspaceId_userId: {
            workspaceId: ws1.id,
            userId: memberUser.id,
          },
        },
        data: { role: 'VIEWER' },
      });

      // Attempt to create project with token
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Demoted Attempt',
          key: 'DEMOTE',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('G. Duplicate project key in same workspace returns HTTP 409 PROJECT_KEY_EXISTS', async () => {
      await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Platform API',
          key: 'API',
        });

      // Attempt creating with same key 'API' in ws1
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Another API',
          key: 'API',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_KEY_EXISTS');
    });

    it('H. Same project key in different workspaces succeeds', async () => {
      const res1 = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Analytics Service',
          key: 'DATA',
        });
      expect(res1.status).toBe(201);

      // Same key 'DATA' in Workspace 2 by foreignUser
      const res2 = await request(app)
        .post(`/api/v1/workspaces/${ws2.id}/projects`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Analytics in WS2',
          key: 'DATA',
        });

      expect(res2.status).toBe(201);
      expect(res2.body.data.workspaceId).toBe(ws2.id);
      expect(res2.body.data.key).toBe('DATA');
    });

    it('O. Invalid payloads rejected with HTTP 400 VALIDATION_ERROR', async () => {
      // Empty name
      const res1 = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: '', key: 'VALID' });
      expect(res1.status).toBe(400);

      // Key with lowercase characters
      const res2 = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Test', key: 'invalid' });
      expect(res2.status).toBe(400);

      // Key too short (< 2 chars)
      const res3 = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Test', key: 'A' });
      expect(res3.status).toBe(400);

      // Key too long (> 10 chars)
      const res4 = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({ name: 'Test', key: 'TOOLONGKEYNAME' });
      expect(res4.status).toBe(400);
    });

    it('P. Mass assignment rejected (unrecognized fields)', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Injected Project',
          key: 'INJECT',
          workspaceId: ws2.id, // Attempting to inject workspaceId
          creatorId: foreignUser.id, // Attempting to inject creatorId
          taskSequence: 999, // Attempting to inject sequence
          role: 'ADMIN',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('R. Concurrent project creation collision handled safely', async () => {
      // Fire 5 simultaneous creation requests with the same key
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          request(app)
            .post(`/api/v1/workspaces/${ws1.id}/projects`)
            .set('Authorization', `Bearer ${ownerToken}`)
            .set('x-taskflow-client', 'web')
            .send({
              name: `Race Project ${i}`,
              key: 'RACE',
            })
        )
      );

      const successes = results.filter(r => r.status === 201);
      const conflicts = results.filter(r => r.status === 409);

      expect(successes.length).toBe(1);
      expect(conflicts.length).toBe(4);
    });

    it('S. Workspace non-member receives HTTP 404 WORKSPACE_NOT_FOUND', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${foreignToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Foreign Project',
          key: 'FOREIGN',
        });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
    });

    it('U. API DTO excludes internal fields and exposes only public-safe attributes', async () => {
      const res = await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Safe DTO Project',
          key: 'SAFEDTO',
        });

      expect(res.status).toBe(201);
      const data = res.body.data;
      expect(data).toHaveProperty('id');
      expect(data).toHaveProperty('workspaceId');
      expect(data).toHaveProperty('name');
      expect(data).toHaveProperty('key');
      expect(data).toHaveProperty('status');
      expect(data).toHaveProperty('creatorId');
      expect(data).toHaveProperty('createdAt');
      expect(data).toHaveProperty('updatedAt');
      expect(data).toHaveProperty('currentUserRole');

      // Assert no raw internal relations or unexpected fields leaked
      expect(data.passwordHash).toBeUndefined();
      expect(data.refreshTokenHash).toBeUndefined();
      expect(data.rawTokens).toBeUndefined();
    });
  });

  // =========================================================================
  // 2. LIST PROJECTS (GET /api/v1/workspaces/:workspaceId/projects)
  // =========================================================================
  describe('List Projects (GET /api/v1/workspaces/:workspaceId/projects)', () => {
    let p1;

    beforeEach(async () => {
      // P1 created by memberUser (Charlie) -> Charlie is LEAD
      p1 = await projectRepository.createProject({
        workspaceId: ws1.id,
        name: 'Alpha Project',
        key: 'ALPHA',
        creatorId: memberUser.id,
      });

      // P2 created by memberUser2 (David) -> David is LEAD
      await projectRepository.createProject({
        workspaceId: ws1.id,
        name: 'Beta Project',
        key: 'BETA',
        creatorId: memberUser2.id,
      });

      // P3 created by ownerUser (Alice) -> Alice is LEAD
      await projectRepository.createProject({
        workspaceId: ws1.id,
        name: 'Gamma Project',
        key: 'GAMMA',
        creatorId: ownerUser.id,
      });
    });

    it('I. Supports status filtering and pagination', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects?status=ACTIVE&page=1&limit=2`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.projects).toHaveLength(2);
      expect(res.body.data.pagination.page).toBe(1);
      expect(res.body.data.pagination.limit).toBe(2);
      expect(res.body.data.pagination.total).toBe(3);
      expect(res.body.data.pagination.totalPages).toBe(2);
    });

    it('J. Non-admin workspace member only sees projects where they are a ProjectMember', async () => {
      // memberUser (Charlie) is member of P1 only
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${memberToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.projects).toHaveLength(1);
      expect(res.body.data.projects[0].id).toBe(p1.id);
      expect(res.body.data.projects[0].currentUserRole).toBe('LEAD');
    });

    it('K. Workspace OWNER and ADMIN see all workspace projects', async () => {
      // Alice (OWNER) sees all 3 projects
      const resOwner = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(resOwner.status).toBe(200);
      expect(resOwner.body.data.projects).toHaveLength(3);

      // Bob (ADMIN) sees all 3 projects
      const resAdmin = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(resAdmin.status).toBe(200);
      expect(resAdmin.body.data.projects).toHaveLength(3);
    });
  });

  // =========================================================================
  // 3. GET PROJECT DETAILS (GET /api/v1/workspaces/:workspaceId/projects/:projectId)
  // =========================================================================
  describe('Get Project Details (GET /api/v1/workspaces/:workspaceId/projects/:projectId)', () => {
    let project;

    beforeEach(async () => {
      project = await projectRepository.createProject({
        workspaceId: ws1.id,
        name: 'Security Audit',
        key: 'SEC',
        description: 'Penetration testing',
        creatorId: memberUser.id,
      });
    });

    it('J. Project non-member receives HTTP 404 PROJECT_NOT_FOUND (anti-enumeration)', async () => {
      // memberUser2 (David) is a workspace member but NOT a member of SEC project
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${memberToken2}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('K. Workspace OWNER and ADMIN can view project details', async () => {
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(project.id);
      expect(res.body.data.name).toBe('Security Audit');
      expect(res.body.data.key).toBe('SEC');
    });

    it('Q. Cross-tenant project ID returns HTTP 404 PROJECT_NOT_FOUND', async () => {
      // Foreign project in Workspace 2
      const foreignProject = await projectRepository.createProject({
        workspaceId: ws2.id,
        name: 'Foreign Project',
        key: 'FOREIGN',
        creatorId: foreignUser.id,
      });

      // Requesting foreignProject using ws1 URL
      const res = await request(app)
        .get(`/api/v1/workspaces/${ws1.id}/projects/${foreignProject.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });
  });

  // =========================================================================
  // 4. UPDATE PROJECT METADATA (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId)
  // =========================================================================
  describe('Update Project Metadata (PATCH /api/v1/workspaces/:workspaceId/projects/:projectId)', () => {
    let project;

    beforeEach(async () => {
      project = await projectRepository.createProject({
        workspaceId: ws1.id,
        name: 'Initial Name',
        key: 'UPDATE',
        description: 'Initial description',
        creatorId: memberUser.id, // memberUser is LEAD
      });

      // Add memberUser2 as CONTRIBUTOR
      await projectRepository.addMember({
        workspaceId: ws1.id,
        projectId: project.id,
        userId: memberUser2.id,
        role: 'CONTRIBUTOR',
      });
    });

    it('L. Project LEAD can update metadata', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Renamed Project',
          description: 'Updated description',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Renamed Project');
      expect(res.body.data.description).toBe('Updated description');
    });

    it('Workspace OWNER and ADMIN can update project metadata', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Admin Renamed',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Admin Renamed');
    });

    it('M. CONTRIBUTOR cannot update metadata (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${memberToken2}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Contributor Rename Attempt',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('N. Project VIEWER cannot update metadata (HTTP 403 INSUFFICIENT_PERMISSIONS)', async () => {
      // Add viewerUser as VIEWER in project
      await projectRepository.addMember({
        workspaceId: ws1.id,
        projectId: project.id,
        userId: viewerUser.id,
        role: 'VIEWER',
      });

      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Viewer Rename Attempt',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');
    });

    it('Cannot update archived project (HTTP 400 PROJECT_ARCHIVED)', async () => {
      // Archive project in database
      await prisma.project.update({
        where: { id: project.id },
        data: { status: 'ARCHIVED' },
      });

      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Archived Mutation Attempt',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('PROJECT_ARCHIVED');
    });

    it('P. Mass assignment rejected on PATCH (cannot change key, status, or workspaceId)', async () => {
      const res = await request(app)
        .patch(`/api/v1/workspaces/${ws1.id}/projects/${project.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('x-taskflow-client', 'web')
        .send({
          name: 'Valid Name',
          key: 'NEWKEY', // Attempting to change key
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
