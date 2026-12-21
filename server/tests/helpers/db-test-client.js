import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is not defined in server/.env');
}

// Strict safety assertion: test database must be an isolated test database
const parsedUrl = new URL(testDatabaseUrl);
if (!parsedUrl.pathname.includes('test')) {
  throw new Error(
    `CRITICAL DATABASE SAFETY GUARD: Refusing to run tests against non-test database: ${parsedUrl.pathname}`
  );
}

let testPool = null;
let testPrisma = null;

export const getTestPool = () => {
  if (!testPool) {
    testPool = new pg.Pool({
      connectionString: testDatabaseUrl,
      options: '-c timezone=UTC',
      max: 4,
      idleTimeoutMillis: 10000,
    });
  }
  return testPool;
};

export const getTestPrisma = () => {
  if (!testPrisma) {
    const pool = getTestPool();
    const adapter = new PrismaPg(pool);
    testPrisma = new PrismaClient({ adapter });
  }
  return testPrisma;
};

/**
 * Truncates all application tables in the dedicated test database.
 * Never runs against development or production databases.
 */
export const cleanTestDatabase = async () => {
  const prisma = getTestPrisma();
  // Truncate in order respecting foreign keys or with CASCADE
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "attachments",
      "task_activities",
      "task_comments",
      "subtasks",
      "task_assignees",
      "tasks",
      "project_members",
      "projects",
      "workspace_invitations",
      "workspace_members",
      "workspaces",
      "password_reset_tokens",
      "sessions",
      "session_families",
      "notifications",
      "users"
    RESTART IDENTITY CASCADE;
  `);
};

export const disconnectTestPrisma = async () => {
  if (testPrisma) {
    await testPrisma.$disconnect();
    testPrisma = null;
  }
  if (testPool) {
    await testPool.end();
    testPool = null;
  }
};

export default {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
};
