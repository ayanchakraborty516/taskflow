import http from 'http';
import { fileURLToPath } from 'url';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

// Ensure test environment variables
process.env.NODE_ENV = 'test';
process.env.PORT = '5000';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

// Dynamically import backend after env vars set
const { default: app } = await import('../../server/src/app.js');
const { getPrismaClient, disconnectPrisma } =
  await import('../../server/src/database/prisma.js');
const { emailService } = await import('../../server/src/modules/auth/email.service.js');
const { initRealtimeServer, closeRealtimeServer } =
  await import('../../server/src/realtime/socket.js');

let backendServer = null;
let viteServer = null;
let originalCwd = process.cwd();

export async function startTestEnvironment() {
  const prisma = getPrismaClient();

  // Verify test database connection
  const dbCheck = await prisma.$queryRaw`SELECT current_database();`;
  const currentDb = dbCheck[0]?.current_database;
  if (currentDb !== 'taskflow_v2_test') {
    throw new Error(
      `SAFETY VIOLATION: Test environment connected to database "${currentDb}", but expected "taskflow_v2_test". Aborting!`
    );
  }

  // Start Express backend on port 5000
  backendServer = http.createServer(app);
  initRealtimeServer(backendServer);
  await new Promise((resolve, reject) => {
    backendServer.listen(5000, '127.0.0.1', () => {
      resolve();
    });
    backendServer.on('error', reject);
  });

  // Switch working directory to client so Tailwind finds client/tailwind.config.js
  originalCwd = process.cwd();
  process.chdir(path.resolve(projectRoot, 'client'));

  // Start Vite frontend server on port 5173
  viteServer = await createViteServer({
    root: path.resolve(projectRoot, 'client'),
    configFile: path.resolve(projectRoot, 'client/vite.config.js'),
    server: {
      port: 5173,
      strictPort: true,
    },
    logLevel: 'error',
  });
  await viteServer.listen();

  // Warm up Vite dev server and pre-bundle entrypoint dependencies
  try {
    await fetch('http://localhost:5173/');
    await fetch('http://localhost:5173/register');
    await fetch('http://localhost:5173/@vite/client');
    await fetch('http://localhost:5173/src/main.jsx');
  } catch {
    // ignore
  }

  // Vite's optimizer resolves esbuild output paths relative to the working
  // directory, including after startup. Restore it only after Vite closes.

  return {
    backendUrl: 'http://localhost:5000',
    frontendUrl: 'http://localhost:5173',
    prisma,
  };
}

export async function stopTestEnvironment() {
  if (viteServer) {
    try {
      await viteServer.close();
    } catch {
      // ignore
    }
    viteServer = null;
  }

  if (backendServer) {
    // Socket.IO closes its underlying HTTP server too.
    await closeRealtimeServer();
    backendServer = null;
  }

  await disconnectPrisma();
  process.chdir(originalCwd);
}

export async function cleanupTestUsers(pattern = 'e2e-') {
  const prisma = getPrismaClient();
  try {
    // Find matching user IDs
    const users = await prisma.user.findMany({
      where: { email: { contains: pattern } },
      select: { id: true },
    });
    const userIds = users.map(u => u.id);

    // Find workspaces created by these users or matching pattern
    const workspaceOrFilters = [{ slug: { contains: pattern } }];
    if (userIds.length > 0) {
      workspaceOrFilters.push({ creatorId: { in: userIds } });
    }
    const workspaces = await prisma.workspace.findMany({
      where: {
        OR: workspaceOrFilters,
      },
      select: { id: true },
    });
    const workspaceIds = workspaces.map(w => w.id);

    // Delete tasks, projects, invitations, and members in these workspaces
    if (workspaceIds.length > 0) {
      await prisma.task.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.project.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.workspaceInvitation.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.workspaceMember.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
    }

    // Delete remaining comments, tasks, and projects for these users
    if (userIds.length > 0) {
      await prisma.taskComment.deleteMany({
        where: { authorId: { in: userIds } },
      });
      await prisma.task.deleteMany({
        where: { reporterId: { in: userIds } },
      });
      await prisma.project.deleteMany({
        where: { creatorId: { in: userIds } },
      });
    }

    // Delete remaining invitations matching pattern or inviter
    const invitationOrFilters = [{ email: { contains: pattern } }];
    if (userIds.length > 0) {
      invitationOrFilters.push({ inviterId: { in: userIds } });
    }
    await prisma.workspaceInvitation.deleteMany({
      where: {
        OR: invitationOrFilters,
      },
    });

    if (userIds.length > 0) {
      // Delete remaining memberships
      await prisma.workspaceMember.deleteMany({
        where: { userId: { in: userIds } },
      });

      // Delete users
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }
  } catch (err) {
    console.error('Error during test user cleanup:', err);
  }
}

export function getMockEmails() {
  return emailService.getSentEmails();
}

export function clearMockEmails() {
  emailService.clearSentEmails();
}

export function getLatestResetEmail(email) {
  const emails = emailService.getSentEmails();
  return emails
    .slice()
    .reverse()
    .find(e => e.to.toLowerCase() === email.toLowerCase());
}

export function getLatestInvitationEmail(email) {
  const emails = emailService.getSentEmails();
  return emails
    .slice()
    .reverse()
    .find(e => e.to.toLowerCase() === email.toLowerCase());
}
