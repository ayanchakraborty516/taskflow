import http from 'node:http';
import request from 'supertest';
import app from '../src/app.js';
import { initSocketServer } from '../src/sockets/socket.server.js';
import prisma from '../src/database/prisma.client.js';

// Exercise the actual Engine.IO/WebSocket protocol, including session auth.
const connect = (url, token) => new Promise((resolve, reject) => {
  const socket = new WebSocket(url);
  const timer = setTimeout(() => { socket.close(); reject(new Error('Socket connection timed out')); }, 5000);
  socket.onerror = () => { clearTimeout(timer); reject(new Error('Socket transport failed')); };
  socket.onmessage = ({ data }) => {
    const packet = String(data);
    if (packet.startsWith('0')) socket.send(`40${token ? JSON.stringify({ token }) : ''}`);
    if (packet === '2') socket.send('3');
    if (packet.startsWith('40') || packet.startsWith('44')) {
      clearTimeout(timer);
      resolve({ socket, packet });
    }
  };
});

const join = (socket, workspaceId) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Socket room acknowledgement timed out')), 5000);
  socket.onmessage = ({ data }) => {
    const packet = String(data);
    if (packet === '2') socket.send('3');
    if (packet.startsWith('431')) { clearTimeout(timer); resolve(JSON.parse(packet.slice(3))[0]); }
  };
  socket.send(`421${JSON.stringify(['workspace:join', { workspaceId }])}`);
});

describe('WebSocket deployment transport', () => {
  let server;
  let io;
  let origin;
  let websocketUrl;
  const sockets = [];
  beforeAll(async () => {
    server = http.createServer(app);
    io = initSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    websocketUrl = origin.replace('http:', 'ws:') + '/socket.io/?EIO=4&transport=websocket';
  });
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await new Promise((resolve) => io.close(resolve));
  });
  test('accepts only configured browser origins during the transport handshake', async () => {
    const path = '/socket.io/?EIO=4&transport=polling';
    const denied = await fetch(origin + path, { headers: { Origin: 'https://untrusted.taskflow.invalid' } });
    expect([400, 403]).toContain(denied.status);
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    const allowed = await fetch(origin + path, { headers: { Origin: 'http://localhost:5173' } });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });
  test('requires a live session and checks tenant membership over a real WebSocket', async () => {
    const anonymous = await connect(websocketUrl);
    sockets.push(anonymous.socket);
    expect(anonymous.packet).toContain('Authentication required');
    const registered = await request(app).post('/api/auth/register').send({ name: 'Socket Check', email: `socket-${Date.now()}@deployment.test`, password: 'Password123!' });
    expect(registered.status).toBe(201);
    const authenticated = await connect(websocketUrl, registered.body.token);
    sockets.push(authenticated.socket);
    expect(authenticated.packet.startsWith('40')).toBe(true);
    expect(await join(authenticated.socket, registered.body.workspace.id)).toEqual({ success: true });
    expect((await join(authenticated.socket, 'not-a-member')).success).toBe(false);
    await prisma.refreshToken.updateMany({ where: { userId: registered.body.user.id }, data: { revokedAt: new Date() } });
    expect((await join(authenticated.socket, registered.body.workspace.id)).success).toBe(false);
  });
});
