import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { io as createSocketClient } from 'socket.io-client';
import app, { httpLogSerializers } from '../../src/app.js';
import storageAdapter from '../../src/modules/attachments/storage.adapter.js';
import { initRealtimeServer, closeRealtimeServer } from '../../src/realtime/socket.js';
import userRepository from '../../src/modules/users/user.repository.js';
import emailService from '../../src/modules/auth/email.service.js';
import {
  cleanTestDatabase,
  disconnectTestPrisma,
  getTestPrisma,
} from '../helpers/db-test-client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const waitForEvent = (socket, event, timeoutMs = 4000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for socket event: ${event}`)),
      timeoutMs
    );
    socket.once(event, payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const connectClient = async (baseUrl, token) => {
  const client = createSocketClient(baseUrl, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    client.once('connect_error', err => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return client;
};

const emitWithAck = (socket, event, payload) =>
  new Promise(resolve => {
    socket.emit(event, payload, ack => resolve(ack));
  });

describe('Phase 2B: Concurrency, Security & Realtime Hardening', () => {
  const prisma = getTestPrisma();
  let httpServer;
  let socketBaseUrl;
  let openClients = [];

  let owner;
  let member;
  let ws1;
  let ws2;
  let proj1;
  let proj2;
  let task1;

  const password = 'StrongPassword123!';

  const registerAndLogin = async (email, displayName) => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .set('x-taskflow-client', 'web')
      .send({ email, displayName, password });
    expect(reg.status).toBe(201);
    return login(email);
  };

  const login = async email => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('x-taskflow-client', 'web')
      .send({ email, password });
    expect(res.status).toBe(200);
    const setCookie = res.headers['set-cookie'] || [];
    return {
      user: res.body.data.user,
      token: res.body.data.accessToken,
      cookie: setCookie.map(c => c.split(';')[0]).join('; '),
    };
  };

  const trackClient = client => {
    openClients.push(client);
    return client;
  };

  beforeEach(async () => {
    await cleanTestDatabase();
    emailService.clearSentEmails();
    vi.restoreAllMocks();

    httpServer = http.createServer(app);
    initRealtimeServer(httpServer);
    await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    socketBaseUrl = `http://127.0.0.1:${port}`;

    owner = await registerAndLogin('owner.p2b@example.com', 'Owner P2B');
    member = await registerAndLogin('member.p2b@example.com', 'Member P2B');

    const ws1Res = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'WS One', slug: 'ws-one-p2b' });
    ws1 = ws1Res.body.data.workspace;

    const ws2Res = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'WS Two', slug: 'ws-two-p2b' });
    ws2 = ws2Res.body.data.workspace;

    await prisma.workspaceMember.createMany({
      data: [
        { workspaceId: ws1.id, userId: member.user.id, role: 'MEMBER' },
        { workspaceId: ws2.id, userId: member.user.id, role: 'MEMBER' },
      ],
    });

    const p1Res = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'Project One', key: 'ONE' });
    proj1 = p1Res.body.data;

    const p2Res = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ name: 'Project Two', key: 'TWO' });
    proj2 = p2Res.body.data;

    for (const proj of [proj1, proj2]) {
      await request(app)
        .post(`/api/v1/workspaces/${ws1.id}/projects/${proj.id}/members`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-taskflow-client', 'web')
        .send({ userId: member.user.id, role: 'CONTRIBUTOR' });
    }

    const tRes = await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${proj1.id}/tasks`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'Attachment Task', priority: 'MEDIUM' });
    task1 = tRes.body.data;
  });

  afterAll(async () => {
    for (const c of openClients) {
      c.disconnect();
    }
    openClients = [];
    await closeRealtimeServer();
    if (httpServer?.listening) {
      await new Promise(resolve => httpServer.close(resolve));
    }
    await disconnectTestPrisma();
  });

  const cleanupPerTest = async () => {
    for (const c of openClients) {
      c.disconnect();
    }
    openClients = [];
    await closeRealtimeServer();
    if (httpServer?.listening) {
      await new Promise(resolve => httpServer.close(resolve));
    }
  };

  it('uploads attachment outside DB transaction, cleans up blob on concurrent archive, and supports concurrent uploads', async () => {
    const base = `/api/v1/workspaces/${ws1.id}/projects/${proj1.id}/tasks/${task1.id}/attachments`;
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);

    // 1. Unauthorized upload (outsider / non-member VIEWER) must NOT call putObject
    const viewer = await registerAndLogin('viewer.p2b@example.com', 'Viewer P2B');
    await prisma.workspaceMember.create({
      data: { workspaceId: ws1.id, userId: viewer.user.id, role: 'VIEWER' },
    });
    await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${proj1.id}/members`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ userId: viewer.user.id, role: 'VIEWER' });

    const origPut = storageAdapter.putObject.bind(storageAdapter);
    const origDel = storageAdapter.deleteObject.bind(storageAdapter);
    const putSpy = vi.spyOn(storageAdapter, 'putObject').mockImplementation(origPut);
    const delSpy = vi.spyOn(storageAdapter, 'deleteObject').mockImplementation(origDel);

    const deniedRes = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${viewer.token}`)
      .set('x-taskflow-client', 'web')
      .attach('file', pngBuf, { filename: 'nope.png', contentType: 'image/png' });
    expect(deniedRes.status).toBe(403);
    expect(putSpy).not.toHaveBeenCalled();

    // 2. Concurrent archive while putObject is in flight -> revalidation rejects & blob deleted
    let uploadedKey = null;
    putSpy.mockImplementationOnce(async args => {
      const result = await origPut(args);
      uploadedKey = args.storageKey;
      // Archive project between putObject and the persistence transaction
      await prisma.project.update({
        where: { id: proj1.id },
        data: { status: 'ARCHIVED' },
      });
      return result;
    });

    const raceRes = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .attach('file', pngBuf, { filename: 'raced.png', contentType: 'image/png' });

    expect(raceRes.status).toBe(400);
    expect(raceRes.body.error.code).toBe('PROJECT_ARCHIVED');
    expect(uploadedKey).toBeTruthy();
    expect(delSpy).toHaveBeenCalledWith({ storageKey: uploadedKey });
    expect(await prisma.attachment.count({ where: { taskId: task1.id } })).toBe(0);

    // Reopen project and verify concurrent valid uploads succeed independently
    await prisma.project.update({
      where: { id: proj1.id },
      data: { status: 'ACTIVE' },
    });

    const [up1, up2] = await Promise.all([
      request(app)
        .post(base)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-taskflow-client', 'web')
        .attach('file', pngBuf, { filename: 'one.png', contentType: 'image/png' }),
      request(app)
        .post(base)
        .set('Authorization', `Bearer ${member.token}`)
        .set('x-taskflow-client', 'web')
        .attach('file', pngBuf, { filename: 'two.png', contentType: 'image/png' }),
    ]);

    expect(up1.status).toBe(201);
    expect(up2.status).toBe(201);
    expect(up1.body.data.id).not.toBe(up2.body.data.id);
    expect(await prisma.attachment.count({ where: { taskId: task1.id } })).toBe(2);

    // Cleanup uploaded test blobs
    for (const r of [up1, up2]) {
      await request(app)
        .delete(`${base}/${r.body.data.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-taskflow-client', 'web');
    }

    await cleanupPerTest();
  });

  it('disconnects only the logged-out session family on logout and disconnects all on logout-all', async () => {
    const ownerDevice2 = await login('owner.p2b@example.com');
    const sock1 = trackClient(await connectClient(socketBaseUrl, owner.token));
    const sock2 = trackClient(await connectClient(socketBaseUrl, ownerDevice2.token));
    const memberSock = trackClient(await connectClient(socketBaseUrl, member.token));

    const revokedPromise = waitForEvent(sock1, 'session:revoked');
    const discPromise = waitForEvent(sock1, 'disconnect');

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', owner.cookie)
      .set('x-taskflow-client', 'web');
    expect(logoutRes.status).toBe(200);

    const revoked = await revokedPromise;
    await discPromise;
    expect(revoked.reason).toBe('LOGOUT');
    expect(sock1.connected).toBe(false);
    // Other device & other user remain connected
    expect(sock2.connected).toBe(true);
    expect(memberSock.connected).toBe(true);

    // logout-all disconnects device 2 while preserving member
    const revokedAllPromise = waitForEvent(sock2, 'session:revoked');
    const discAllPromise = waitForEvent(sock2, 'disconnect');
    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${ownerDevice2.token}`)
      .set('x-taskflow-client', 'web');
    expect(logoutAllRes.status).toBe(200);

    expect((await revokedAllPromise).reason).toBe('LOGOUT_ALL');
    await discAllPromise;
    expect(sock2.connected).toBe(false);
    expect(memberSock.connected).toBe(true);

    await cleanupPerTest();
  });

  it('disconnects active sockets on password change, password reset, and account deactivation', async () => {
    // 1. Password change
    const s1 = trackClient(await connectClient(socketBaseUrl, member.token));
    const rev1 = waitForEvent(s1, 'session:revoked');
    const chRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${member.token}`)
      .set('x-taskflow-client', 'web')
      .send({ currentPassword: password, newPassword: 'NewStrongPassword456!' });
    expect(chRes.status).toBe(200);
    expect((await rev1).reason).toBe('PASSWORD_CHANGED');

    // 2. Password reset
    const login2 = await request(app)
      .post('/api/v1/auth/login')
      .set('x-taskflow-client', 'web')
      .send({ email: 'member.p2b@example.com', password: 'NewStrongPassword456!' });
    expect(login2.status).toBe(200);
    const s2 = trackClient(
      await connectClient(socketBaseUrl, login2.body.data.accessToken)
    );

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('x-taskflow-client', 'web')
      .send({ email: 'member.p2b@example.com' });
    expect(forgotRes.status).toBe(200);
    const sent = emailService.getSentEmails();
    const rawToken = sent[sent.length - 1].metadata.rawToken;

    const rev2 = waitForEvent(s2, 'session:revoked');
    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('x-taskflow-client', 'web')
      .send({ token: rawToken, password: 'ResetStrongPassword789!' });
    expect(resetRes.status).toBe(200);
    expect((await rev2).reason).toBe('PASSWORD_RESET');

    // 3. Account deactivation
    const login3 = await request(app)
      .post('/api/v1/auth/login')
      .set('x-taskflow-client', 'web')
      .send({ email: 'member.p2b@example.com', password: 'ResetStrongPassword789!' });
    expect(login3.status).toBe(200);
    const s3 = trackClient(
      await connectClient(socketBaseUrl, login3.body.data.accessToken)
    );
    const ownerSock = trackClient(await connectClient(socketBaseUrl, owner.token));

    const rev3 = waitForEvent(s3, 'session:revoked');
    await userRepository.deactivateUser(member.user.id);
    expect((await rev3).reason).toBe('ACCOUNT_DEACTIVATED');
    expect(ownerSock.connected).toBe(true);

    await cleanupPerTest();
  });

  it('evicts member sockets from project and workspace rooms upon removal and departure', async () => {
    const memberSock = trackClient(await connectClient(socketBaseUrl, member.token));
    const ownerSock = trackClient(await connectClient(socketBaseUrl, owner.token));

    expect(
      (await emitWithAck(memberSock, 'join:workspace', { workspaceId: ws1.id })).ok
    ).toBe(true);
    expect(
      (await emitWithAck(memberSock, 'join:workspace', { workspaceId: ws2.id })).ok
    ).toBe(true);
    expect(
      (
        await emitWithAck(memberSock, 'join:project', {
          workspaceId: ws1.id,
          projectId: proj1.id,
        })
      ).ok
    ).toBe(true);
    expect(
      (
        await emitWithAck(memberSock, 'join:project', {
          workspaceId: ws1.id,
          projectId: proj2.id,
        })
      ).ok
    ).toBe(true);
    expect(
      (
        await emitWithAck(ownerSock, 'join:project', {
          workspaceId: ws1.id,
          projectId: proj1.id,
        })
      ).ok
    ).toBe(true);

    // 1. Remove member from proj1 -> member evicted from proj1 room only
    let memberGotProj1Event = false;
    memberSock.on('task:created', payload => {
      if (payload?.task?.projectId === proj1.id) memberGotProj1Event = true;
    });

    const rmProjRes = await request(app)
      .delete(
        `/api/v1/workspaces/${ws1.id}/projects/${proj1.id}/members/${member.user.id}`
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web');
    expect(rmProjRes.status).toBe(200);

    const ownerGotTask = waitForEvent(ownerSock, 'task:created');
    await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${proj1.id}/tasks`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'After removal', priority: 'LOW' });
    await ownerGotTask;
    await new Promise(r => setTimeout(r, 80));
    expect(memberGotProj1Event).toBe(false);
    expect(memberSock.connected).toBe(true);

    // 2. Remove member from ws1 -> evicted from ws1 AND proj2, still connected in ws2
    let memberGotWs1OrProj2 = false;
    memberSock.on('task:created', payload => {
      if (payload?.task?.projectId === proj2.id) memberGotWs1OrProj2 = true;
    });

    const rmWsRes = await request(app)
      .delete(`/api/v1/workspaces/${ws1.id}/members/${member.user.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web');
    expect(rmWsRes.status).toBe(200);

    // Create task in proj2; member must NOT receive it
    await request(app)
      .post(`/api/v1/workspaces/${ws1.id}/projects/${proj2.id}/tasks`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-taskflow-client', 'web')
      .send({ title: 'After ws removal', priority: 'LOW' });
    await new Promise(r => setTimeout(r, 80));
    expect(memberGotWs1OrProj2).toBe(false);
    expect(memberSock.connected).toBe(true);

    // Verify member can no longer re-join proj1 or ws1
    expect(
      (await emitWithAck(memberSock, 'join:workspace', { workspaceId: ws1.id })).ok
    ).toBe(false);
    expect(
      (
        await emitWithAck(memberSock, 'join:project', {
          workspaceId: ws1.id,
          projectId: proj2.id,
        })
      ).ok
    ).toBe(false);

    // Verify member still has access to ws2
    expect(
      (await emitWithAck(memberSock, 'join:workspace', { workspaceId: ws2.id })).ok
    ).toBe(true);

    await cleanupPerTest();
  });

  it('sanitizes Pino HTTP request logs and configures strict Vercel CSP/HSTS headers', async () => {
    const serialized = httpLogSerializers.req({
      id: 'req-123',
      method: 'GET',
      url: '/api/v1/auth/reset-password?token=super-secret&email=alice@example.com',
      headers: {
        authorization: 'Bearer secret-jwt',
        cookie: 'taskflow_rt=secret-cookie',
      },
      remoteAddress: '10.0.0.1',
    });

    expect(serialized).toEqual({
      id: 'req-123',
      method: 'GET',
      url: '/api/v1/auth/reset-password',
    });
    expect(serialized).not.toHaveProperty('headers');
    expect(serialized).not.toHaveProperty('remoteAddress');

    const vercelConfigPath = path.resolve(__dirname, '../../../client/vercel.json');
    const vercelConfig = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8'));
    const headers = vercelConfig.headers?.[0]?.headers || [];
    const byKey = new Map(headers.map(h => [h.key, h.value]));

    expect(byKey.get('Strict-Transport-Security')).toContain('max-age=31536000');
    const csp = byKey.get('Content-Security-Policy');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');
    expect(csp).toContain('https://*.onrender.com');
    expect(csp).toContain('wss://*.onrender.com');

    await cleanupPerTest();
  });
});
