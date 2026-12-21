import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import {
  cleanTestDatabase,
  disconnectTestPrisma,
  getTestPrisma,
} from '../helpers/db-test-client.js';
import { escapeHtml, buildInvitationUrl } from '../../src/modules/auth/email.service.js';

describe('Integration: Flagship Features & Security Regression Suite', () => {
  const prisma = getTestPrisma();
  let ownerToken;
  let ownerUser;
  let viewerToken;
  let viewerUser;
  let outsiderToken;
  let workspace;
  let project;
  let task;

  const registerAndLogin = async (email, displayName) => {
    const password = 'StrongPassword123!';
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .set('x-taskflow-client', 'web')
      .send({ email, displayName, password });
    expect(reg.status).toBe(201);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('x-taskflow-client', 'web')
      .send({ email, password });
    expect(login.status).toBe(200);
    return {
      user: login.body.data.user,
      token: login.body.data.accessToken,
    };
  };

  beforeEach(async () => {
    await cleanTestDatabase();
    const o = await registerAndLogin('owner.flagship@example.com', 'Owner User');
    ownerUser = o.user;
    ownerToken = o.token;

    const v = await registerAndLogin('viewer.flagship@example.com', 'Viewer User');
    viewerUser = v.user;
    viewerToken = v.token;

    const out = await registerAndLogin('outsider.flagship@example.com', 'Outsider');
    outsiderToken = out.token;

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'Flagship WS', slug: 'flagship-ws' });
    expect(wsRes.status).toBe(201);
    workspace = wsRes.body.data.workspace;

    // Add viewerUser as workspace MEMBER
    await prisma.workspaceMember.create({
      data: {
        workspaceId: workspace.id,
        userId: viewerUser.id,
        role: 'MEMBER',
      },
    });

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'Core Platform', key: 'CORE', description: 'Main project' });
    expect(projRes.status).toBe(201);
    project = projRes.body.data;

    // Add viewerUser to project as VIEWER
    await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: viewerUser.id, role: 'VIEWER' });

    const taskRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'First task', priority: 'HIGH' });
    expect(taskRes.status).toBe(201);
    task = taskRes.body.data;
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('rejects invalid workspaceId UUID on /projects with 400 (never 500)', async () => {
    const res = await request(app)
      .get('/api/v1/workspaces/not-a-uuid/projects')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('allows workspace OWNER who also holds ProjectMember(VIEWER) to update tasks', async () => {
    await prisma.projectMember.update({
      where: {
        projectId_userId: { projectId: project.id, userId: ownerUser.id },
      },
      data: { role: 'VIEWER' },
    });

    const res = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Owner Override Title', status: 'IN_PROGRESS' });

    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe('Owner Override Title');
    expect(res.body.data.status).toBe('IN_PROGRESS');
  });

  it('returns complete DTO on idempotent updateProjectStatus', async () => {
    const res = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ status: 'ACTIVE' });

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(project.id);
    expect(res.body.data.name).toBe('Core Platform');
    expect(res.body.data.key).toBe('CORE');
    expect(res.body.data.creatorId).toBe(ownerUser.id);
    expect(res.body.data.createdAt).toBeTruthy();
    expect(res.body.data.updatedAt).toBeTruthy();
  });

  it('enforces COMPLETED project read-only on project metadata edits', async () => {
    const statusRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ status: 'COMPLETED' });
    expect(statusRes.status).toBe(200);

    const editRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/projects/${project.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'Renamed Completed' });
    expect(editRes.status).toBe(400);
    expect(editRes.body.error.code).toBe('PROJECT_COMPLETED');
  });

  it('supports GET /dashboard, GET /my-tasks, and notifications end-to-end with tenant isolation', async () => {
    // Assign task to viewerUser -> triggers notification
    const assignRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/assignees`
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: viewerUser.id });
    expect(assignRes.status).toBe(201);

    // Wait briefly for post-commit best-effort notification insert
    await new Promise(r => setTimeout(r, 150));

    // Dashboard metrics for owner
    const dashRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/dashboard`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.projects.total).toBe(1);
    expect(dashRes.body.data.tasks.total).toBe(1);
    expect(dashRes.body.data.tasks.byStatus.TODO).toBe(1);
    expect(dashRes.body.data.members.total).toBe(2);
    expect(dashRes.body.data.recentActivity.length).toBeGreaterThanOrEqual(1);

    // My Tasks for viewerUser
    const myTasksRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/my-tasks?scope=assigned`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(myTasksRes.status).toBe(200);
    expect(myTasksRes.body.data.tasks.length).toBe(1);
    expect(myTasksRes.body.data.tasks[0].key).toBe(task.key);

    // Notifications for viewerUser
    const notifRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/notifications`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    const notifId = notifRes.body.data.notifications[0].id;

    // Mark read
    const readRes = await request(app)
      .patch(`/api/v1/workspaces/${workspace.id}/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .set('x-taskflow-client', 'web');
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.notification.readAt).toBeTruthy();

    // Outsider cannot access dashboard, my-tasks, or notifications (404 anti-enumeration)
    const outDash = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/dashboard`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outDash.status).toBe(404);
  });

  it('supports safe attachment upload/download/delete and rejects HTML/spoofed signatures', async () => {
    const base = `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}/attachments`;

    // Reject HTML upload (XSS defense)
    const htmlRes = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.html',
        contentType: 'text/html',
      });
    expect(htmlRes.status).toBe(400);
    expect(htmlRes.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Reject spoofed PNG magic bytes
    const spoofRes = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .attach('file', Buffer.from('not-a-real-png'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe('INVALID_FILE_SIGNATURE');

    // Valid PNG upload (minimal 8-byte PNG signature + payload)
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const upRes = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web')
      .attach('file', pngBuf, { filename: 'diagram.png', contentType: 'image/png' });
    expect(upRes.status).toBe(201);
    const attId = upRes.body.data.id;

    // Safe download headers
    const dlRes = await request(app)
      .get(`${base}/${attId}/download`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(dlRes.headers['content-security-policy']).toBe('sandbox');
    expect(dlRes.headers['content-disposition']).toMatch(/^attachment;/);

    // VIEWER cannot delete someone else's attachment
    const viewerDel = await request(app)
      .delete(`${base}/${attId}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .set('x-taskflow-client', 'web');
    expect(viewerDel.status).toBe(403);

    // OWNER can delete attachment
    const ownerDel = await request(app)
      .delete(`${base}/${attId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web');
    expect(ownerDel.status).toBe(200);
  });

  it('supports DELETE /tasks/:taskId for LEAD/OWNER and denies VIEWER', async () => {
    const url = `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${task.id}`;

    const viewerDel = await request(app)
      .delete(url)
      .set('Authorization', `Bearer ${viewerToken}`)
      .set('x-taskflow-client', 'web');
    expect(viewerDel.status).toBe(403);

    const ownerDel = await request(app)
      .delete(url)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-taskflow-client', 'web');
    expect(ownerDel.status).toBe(200);

    const afterGet = await request(app)
      .get(url)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afterGet.status).toBe(404);
  });

  it('supports sortBy=position and search filter on GET /tasks', async () => {
    const url = `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks?sortBy=position&sortOrder=asc&search=First`;
    const res = await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.tasks.length).toBe(1);
    expect(res.body.data.tasks[0].id).toBe(task.id);
  });

  it('escapes HTML in email helper and builds clean invite URLs', () => {
    expect(escapeHtml('<script>"test"&\'x\'')).toBe(
      '&lt;script&gt;&quot;test&quot;&amp;&#39;x&#39;'
    );
    expect(buildInvitationUrl('abc123')).toMatch(/^https?:\/\/[^,]+#token=abc123$/);
  });
});
