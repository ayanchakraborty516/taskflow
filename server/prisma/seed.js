import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Strict safety guard: Never seed in production
if (process.env.NODE_ENV === 'production') {
  console.error(
    'CRITICAL SAFETY ERROR: Seed script cannot run in production environment!'
  );
  process.exit(1);
}

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  options: '-c timezone=UTC',
});
const prisma = new PrismaClient({ adapter });

async function seed() {
  console.log('--- Starting TaskFlow 2.0 Idempotent Development Seed ---');

  // 1. Synthetic Test Users (obviously synthetic, no real credentials)
  const userAlice = await prisma.user.upsert({
    where: { email: 'alice.dev@synthetic.taskflow.local' },
    update: {},
    create: {
      email: 'alice.dev@synthetic.taskflow.local',
      displayName: 'Alice Vance (Synthetic)',
      passwordHash: '$2b$12$syntheticTestPasswordHashAlice1234567890abcdef',
      avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
      isActive: true,
    },
  });

  const userBob = await prisma.user.upsert({
    where: { email: 'bob.dev@synthetic.taskflow.local' },
    update: {},
    create: {
      email: 'bob.dev@synthetic.taskflow.local',
      displayName: 'Bob Stone (Synthetic)',
      passwordHash: '$2b$12$syntheticTestPasswordHashBob1234567890abcdef',
      avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
      isActive: true,
    },
  });

  console.log(`✓ Seeded users: ${userAlice.email}, ${userBob.email}`);

  // 2. Synthetic Workspaces
  const wsAcme = await prisma.workspace.upsert({
    where: { slug: 'acme-innovations' },
    update: {},
    create: {
      name: 'Acme Innovations',
      slug: 'acme-innovations',
      creatorId: userAlice.id,
      members: {
        create: [
          { userId: userAlice.id, role: 'OWNER' },
          { userId: userBob.id, role: 'MEMBER' },
        ],
      },
    },
  });

  const wsGlobex = await prisma.workspace.upsert({
    where: { slug: 'globex-corp' },
    update: {},
    create: {
      name: 'Globex Corporation',
      slug: 'globex-corp',
      creatorId: userBob.id,
      members: {
        create: [
          { userId: userBob.id, role: 'OWNER' },
          { userId: userAlice.id, role: 'VIEWER' },
        ],
      },
    },
  });

  console.log(`✓ Seeded workspaces: ${wsAcme.slug}, ${wsGlobex.slug}`);

  // 3. Projects for Acme Innovations
  const projCore = await prisma.project.upsert({
    where: {
      workspaceId_key: {
        workspaceId: wsAcme.id,
        key: 'CORE',
      },
    },
    update: {},
    create: {
      workspaceId: wsAcme.id,
      name: 'Core Platform',
      key: 'CORE',
      description: 'Foundational backend services and APIs',
      creatorId: userAlice.id,
      status: 'ACTIVE',
      taskSequence: 2,
      members: {
        create: [
          { userId: userAlice.id, role: 'LEAD' },
          { userId: userBob.id, role: 'CONTRIBUTOR' },
        ],
      },
    },
  });

  const projMobile = await prisma.project.upsert({
    where: {
      workspaceId_key: {
        workspaceId: wsAcme.id,
        key: 'MBL',
      },
    },
    update: {},
    create: {
      workspaceId: wsAcme.id,
      name: 'Mobile Client',
      key: 'MBL',
      description: 'iOS and Android client applications',
      creatorId: userAlice.id,
      status: 'ACTIVE',
      taskSequence: 0,
      members: {
        create: [{ userId: userAlice.id, role: 'LEAD' }],
      },
    },
  });

  // Projects for Globex Corporation
  const projInfra = await prisma.project.upsert({
    where: {
      workspaceId_key: {
        workspaceId: wsGlobex.id,
        key: 'INFRA',
      },
    },
    update: {},
    create: {
      workspaceId: wsGlobex.id,
      name: 'Cloud Infrastructure',
      key: 'INFRA',
      description: 'Kubernetes and terraform provisioning',
      creatorId: userBob.id,
      status: 'ACTIVE',
      taskSequence: 1,
      members: {
        create: [{ userId: userBob.id, role: 'LEAD' }],
      },
    },
  });

  console.log(`✓ Seeded projects: ${projCore.key}, ${projMobile.key}, ${projInfra.key}`);

  // 4. Tasks in Acme Core Platform
  const task1 = await prisma.task.upsert({
    where: {
      projectId_key: {
        projectId: projCore.id,
        key: 'CORE-1',
      },
    },
    update: {},
    create: {
      workspaceId: wsAcme.id,
      projectId: projCore.id,
      taskNumber: 1,
      key: 'CORE-1',
      title: 'Setup automated CI/CD pipeline',
      description:
        'Configure GitHub Actions for automated unit testing and container builds.',
      status: 'DONE',
      priority: 'HIGH',
      reporterId: userAlice.id,
      position: 1000,
      assignees: {
        create: [{ userId: userBob.id }],
      },
      subtasks: {
        create: [
          { title: 'Write workflow YAML', isCompleted: true, position: 1 },
          { title: 'Verify test runner on Windows', isCompleted: true, position: 2 },
        ],
      },
      comments: {
        create: [
          {
            authorId: userBob.id,
            content: 'Pipeline configured and tested successfully.',
          },
        ],
      },
    },
  });

  const task2 = await prisma.task.upsert({
    where: {
      projectId_key: {
        projectId: projCore.id,
        key: 'CORE-2',
      },
    },
    update: {},
    create: {
      workspaceId: wsAcme.id,
      projectId: projCore.id,
      taskNumber: 2,
      key: 'CORE-2',
      title: 'Implement database connection pooling and health check',
      description:
        'Integrate Prisma 7 with pg adapter and non-destructive health checks.',
      status: 'IN_PROGRESS',
      priority: 'URGENT',
      reporterId: userAlice.id,
      position: 2000,
      assignees: {
        create: [{ userId: userAlice.id }],
      },
    },
  });

  // Task in Globex Infrastructure
  const taskInfra1 = await prisma.task.upsert({
    where: {
      projectId_key: {
        projectId: projInfra.id,
        key: 'INFRA-1',
      },
    },
    update: {},
    create: {
      workspaceId: wsGlobex.id,
      projectId: projInfra.id,
      taskNumber: 1,
      key: 'INFRA-1',
      title: 'Configure VPC network peering',
      description: 'Establish secure private connection across regional clusters.',
      status: 'TODO',
      priority: 'HIGH',
      reporterId: userBob.id,
      position: 1000,
      assignees: {
        create: [{ userId: userBob.id }],
      },
    },
  });

  console.log(`✓ Seeded tasks: ${task1.key}, ${task2.key}, ${taskInfra1.key}`);
  console.log('--- Development Seed Completed Successfully ---');
}

seed()
  .catch(err => {
    console.error('Seed execution error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
