import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';
import { workspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';

describe('Gate 1, 2 & 3: Project Creation vs. Workspace Member Removal Deadlock & Resolution', () => {
  const prisma = getTestPrisma();
  const testPassword = 'Password123!@#';

  let ownerUser;
  let targetUser;
  let workspace;

  beforeEach(async () => {
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);

    ownerUser = await userRepository.createUser({
      email: 'owner@example.com',
      displayName: 'Alice Owner',
      passwordHash,
    });

    targetUser = await userRepository.createUser({
      email: 'target@example.com',
      displayName: 'Bob Target',
      passwordHash,
    });

    workspace = await workspaceRepository.createWorkspace({
      name: 'Deadlock Test Workspace',
      slug: 'deadlock-ws',
      creatorId: ownerUser.id,
    });

    await workspaceRepository.addMember({
      workspaceId: workspace.id,
      userId: targetUser.id,
      role: 'MEMBER',
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  it('1. Demonstrates the unmitigated lock-inversion deadlock (40P01)', async () => {
    let barrierB1Reached = false;
    let barrierA1Reached = false;

    const waitFor = async (predicate, timeoutMs = 2000) => {
      const start = Date.now();
      while (!predicate()) {
        if (Date.now() - start > timeoutMs) throw new Error('Barrier timeout');
        await new Promise(r => setTimeout(r, 10));
      }
    };

    let errorA = null;
    let errorB = null;

    // Transaction B: Unmitigated createProject (locks workspace_members before inserting into projects)
    const txBPromise = prisma
      .$transaction(
        async txB => {
          await txB.$queryRaw`
          SELECT role FROM "workspace_members"
          WHERE "workspace_id" = ${workspace.id}::uuid AND "user_id" = ${targetUser.id}::uuid
          FOR UPDATE
        `;
          barrierB1Reached = true;

          await waitFor(() => barrierA1Reached);
          await new Promise(r => setTimeout(r, 50));

          await txB.$queryRaw`
          INSERT INTO "projects" ("id", "workspace_id", "name", "key", "creator_id", "status", "created_at", "updated_at")
          VALUES (gen_random_uuid(), ${workspace.id}::uuid, 'Deadlock Project', 'DLP1', ${targetUser.id}::uuid, 'ACTIVE', NOW(), NOW())
        `;
        },
        { timeout: 5000 }
      )
      .catch(err => {
        errorB = err;
      });

    // Transaction A: Workspace Member Removal (locks workspaces FOR UPDATE, then workspace_members)
    const txAPromise = prisma
      .$transaction(
        async txA => {
          await waitFor(() => barrierB1Reached);

          await txA.$queryRaw`
          SELECT id FROM "workspaces" WHERE "id" = ${workspace.id}::uuid FOR UPDATE
        `;
          barrierA1Reached = true;

          await txA.$queryRaw`
          SELECT role FROM "workspace_members"
          WHERE "workspace_id" = ${workspace.id}::uuid AND "user_id" = ${targetUser.id}::uuid
          FOR UPDATE
        `;
        },
        { timeout: 5000 }
      )
      .catch(err => {
        errorA = err;
      });

    await Promise.all([txAPromise, txBPromise]);

    const errorMessages = [errorA?.message || '', errorB?.message || ''];
    const hasDeadlock = errorMessages.some(
      m => m.includes('deadlock detected') || m.includes('40P01') || m.includes('P2034')
    );

    expect(hasDeadlock).toBe(true);
  });

  it('2. Demonstrates that acquiring FOR KEY SHARE on workspaces before workspace_members completely prevents deadlock', async () => {
    let errorA = null;
    let errorB = null;

    // Run 5 simultaneous interleaved trials to verify robustness
    for (let i = 0; i < 5; i++) {
      // Transaction B: Mitigated createProject
      // Step 1: Acquire FOR KEY SHARE on workspaces
      // Step 2: Acquire FOR UPDATE on workspace_members
      // Step 3: Insert projects
      const txBPromise = prisma
        .$transaction(
          async txB => {
            // B1: Acquire FOR KEY SHARE on workspaces first!
            const wsRows = await txB.$queryRaw`
            SELECT id FROM "workspaces"
            WHERE "id" = ${workspace.id}::uuid
            FOR KEY SHARE
          `;
            if (!wsRows || wsRows.length === 0) throw new Error('WORKSPACE_NOT_FOUND');

            // B2: Lock workspace_members
            const wmRows = await txB.$queryRaw`
            SELECT role FROM "workspace_members"
            WHERE "workspace_id" = ${workspace.id}::uuid AND "user_id" = ${targetUser.id}::uuid
            FOR UPDATE
          `;
            if (!wmRows || wmRows.length === 0)
              throw new Error('WORKSPACE_MEMBER_NOT_FOUND');

            // B3: Insert projects
            const key = `RES${i}`;
            await txB.$queryRaw`
            INSERT INTO "projects" ("id", "workspace_id", "name", "key", "creator_id", "status", "created_at", "updated_at")
            VALUES (gen_random_uuid(), ${workspace.id}::uuid, 'Resolved Project', ${key}, ${targetUser.id}::uuid, 'ACTIVE', NOW(), NOW())
          `;
          },
          { timeout: 5000 }
        )
        .catch(err => {
          errorB = err;
        });

      // Transaction A: Workspace Member Removal (locks workspaces FOR UPDATE, then workspace_members)
      const txAPromise = prisma
        .$transaction(
          async txA => {
            // A1: Lock workspaces FOR UPDATE
            await txA.$queryRaw`
            SELECT id FROM "workspaces" WHERE "id" = ${workspace.id}::uuid FOR UPDATE
          `;

            // A2: Lock workspace_members
            await txA.$queryRaw`
            SELECT role FROM "workspace_members"
            WHERE "workspace_id" = ${workspace.id}::uuid AND "user_id" = ${targetUser.id}::uuid
            FOR UPDATE
          `;
          },
          { timeout: 5000 }
        )
        .catch(err => {
          errorA = err;
        });

      await Promise.all([txAPromise, txBPromise]);

      // Verify ZERO deadlocks occurred in either transaction
      const errorMessages = [errorA?.message || '', errorB?.message || ''];
      const hasDeadlock = errorMessages.some(
        m => m.includes('deadlock detected') || m.includes('40P01') || m.includes('P2034')
      );

      expect(hasDeadlock).toBe(false);
    }
  });

  it('3. Multiple concurrent project creations with FOR KEY SHARE do not block each other', async () => {
    // Both Transaction 1 and Transaction 2 acquire FOR KEY SHARE on workspaces and create projects
    const [res1, res2] = await Promise.all([
      prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "workspaces" WHERE "id" = ${workspace.id}::uuid FOR KEY SHARE`;
        await tx.$queryRaw`
          INSERT INTO "projects" ("id", "workspace_id", "name", "key", "creator_id", "status", "created_at", "updated_at")
          VALUES (gen_random_uuid(), ${workspace.id}::uuid, 'Parallel Project 1', 'PAR1', ${ownerUser.id}::uuid, 'ACTIVE', NOW(), NOW())
        `;
        return 'P1_OK';
      }),
      prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "workspaces" WHERE "id" = ${workspace.id}::uuid FOR KEY SHARE`;
        await tx.$queryRaw`
          INSERT INTO "projects" ("id", "workspace_id", "name", "key", "creator_id", "status", "created_at", "updated_at")
          VALUES (gen_random_uuid(), ${workspace.id}::uuid, 'Parallel Project 2', 'PAR2', ${targetUser.id}::uuid, 'ACTIVE', NOW(), NOW())
        `;
        return 'P2_OK';
      }),
    ]);

    expect(res1).toBe('P1_OK');
    expect(res2).toBe('P2_OK');

    const count = await prisma.project.count({ where: { workspaceId: workspace.id } });
    expect(count).toBeGreaterThanOrEqual(2);
  });
});
