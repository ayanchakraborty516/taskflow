import request from 'supertest';
import { jest } from '@jest/globals';
import app from '../src/app.js';
import prisma from '../src/database/prisma.client.js';
import { cleanDatabase } from '../src/database/test-helper.js';
import { envSchema } from '../src/config/env.schema.js';
import { assertTestDatabaseUrl } from '../src/config/test-database.config.js';
import { rateLimit } from '../src/middlewares/rate-limit.middleware.js';
import { handleWorkspaceJoin, canAccessWorkspace } from '../src/sockets/workspace.room.js';

describe('Production security regressions', () => {
  beforeAll(() => cleanDatabase());
  afterAll(() => cleanDatabase());

  test('production refuses default secrets, insecure origins and a missing database', () => {
    expect(envSchema.safeParse({ NODE_ENV: 'production' }).success).toBe(false);
    const config = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://user:pass@db/taskflow?sslmode=require', JWT_SECRET: 'a'.repeat(64), CLIENT_URL: 'https://taskflow.example.org' };
    expect(envSchema.safeParse(config).success).toBe(true);
    expect(envSchema.safeParse({ ...config, CLIENT_URL: '*' }).success).toBe(false);
    expect(envSchema.safeParse({ ...config, CLIENT_URL: 'http://localhost:5173' }).success).toBe(false);
    expect(envSchema.safeParse({ ...config, DATABASE_URL: 'postgresql://user:pass@db/taskflow' }).success).toBe(false);
  });

  test('test database guard rejects production names', () => {
    expect(() => assertTestDatabaseUrl('postgresql://localhost/taskflow')).toThrow(/_test/);
    expect(() => assertTestDatabaseUrl('postgresql://localhost/taskflow?schema=taskflow_test')).toThrow();
    expect(assertTestDatabaseUrl('postgresql://localhost/taskflow_test')).toContain('taskflow_test');
  });

  test('untrusted hosting subdomains cannot make credentialed requests', async () => {
    for (const origin of ['https://attacker.vercel.app', 'https://attacker.onrender.com', 'null']) {
      const res = await request(app).get('/api/health/live').set('Origin', origin);
      expect(res.status).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
    const allowed = await request(app).get('/api/health/live').set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['cache-control']).toBe('no-store');
    expect(allowed.headers['x-request-id']).toBeTruthy();
  });

  test('HTML forms and invalid JSON cannot reach mutations', async () => {
    expect((await request(app).post('/api/auth/login').type('form').send({ email: 'x@y.com', password: 'password' })).status).toBe(415);
    const malformed = await request(app).post('/api/auth/login').type('json').send('{');
    expect(malformed.status).toBe(400);
    expect(malformed.body.message).toBe('Request body must be valid JSON.');
    const oversized = await request(app).post('/api/auth/login').send({ password: 'x'.repeat(300000) });
    expect(oversized.status).toBe(413);
  });

  test('rate limits return a retry window and cannot use forwarded headers as identity', () => {
    const limit = rateLimit(1, 60000, { enabled: true });
    const res = { setHeader: jest.fn() };
    const next = jest.fn();
    const req = { ip: '127.0.0.1', headers: {}, socket: {} };
    limit(req, res, next);
    limit({ ...req, headers: { 'x-forwarded-for': 'different' } }, res, next);
    expect(next.mock.calls[1][0].statusCode).toBe(429);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(Number));
  });

  test('readiness fails closed without exposing database errors', async () => {
    const query = jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('private-database-credential'));
    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain('private-database-credential');
    } finally { query.mockRestore(); }
  });

  test('users, socket rooms and revoked sessions stay within their workspace', async () => {
    const first = await request(app).post('/api/auth/register').send({ name: 'First Owner', email: 'first@security.test', password: 'Password123!' });
    const second = await request(app).post('/api/auth/register').send({ name: 'Second Owner', email: 'second@security.test', password: 'Password123!' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const token = first.body.token;
    const workspaceId = first.body.workspace.id;
    const foreignWorkspaceId = second.body.workspace.id;
    const directory = await request(app).get('/api/users').set('Authorization', `Bearer ${token}`).set('x-workspace-id', workspaceId);
    expect(directory.body.users.map((user) => user.id)).toEqual([first.body.user.id]);
    const foreignUser = await request(app).get(`/api/users/${second.body.user.id}`).set('Authorization', `Bearer ${token}`).set('x-workspace-id', workspaceId);
    expect(foreignUser.status).toBe(404);
    const socket = { data: { token }, rooms: new Set(), join: jest.fn(), id: 'security-test' };
    const ack = jest.fn();
    await handleWorkspaceJoin(socket, { workspaceId: foreignWorkspaceId }, ack);
    expect(socket.join).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    await handleWorkspaceJoin(socket, { workspaceId }, ack);
    expect(socket.join).toHaveBeenCalledWith(`workspace:${workspaceId}`);
    const logout = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).send({});
    expect(logout.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    await expect(canAccessWorkspace(socket, workspaceId)).rejects.toThrow();
  });

  test('concurrent refreshes consume a token only once', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'second@security.test', password: 'Password123!' });
    const cookie = login.headers['set-cookie'].find((value) => value.startsWith('refreshToken=')).split(';')[0];
    const results = await Promise.all([1, 2].map(() => request(app).post('/api/auth/refresh').set('Cookie', cookie).send({})));
    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
    expect(results.every((res) => !res.body.refreshToken)).toBe(true);
  });
});
