import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
  getTestPool,
} from '../../helpers/db-test-client.js';
import { WorkspaceRepository } from '../../../src/modules/workspaces/workspace.repository.js';
import { ProjectRepository } from '../../../src/modules/projects/project.repository.js';
import { UserRepository } from '../../../src/modules/users/user.repository.js';

describe('Integration: Row-Level Security & Tenant Context Mechanism', () => {
  const prisma = getTestPrisma();
  const pool = getTestPool();
  const workspaceRepo = new WorkspaceRepository(prisma);
  const projectRepo = new ProjectRepository(prisma);
  const userRepo = new UserRepository(prisma);

  let userA;
  let wsA;
  let projA;

  beforeEach(async () => {
    await cleanTestDatabase();

    userA = await userRepo.createUser({
      email: 'rls.user@example.com',
      displayName: 'RLS User',
    });
    wsA = await workspaceRepo.createWorkspace({
      name: 'RLS Workspace A',
      slug: 'rls-ws-a',
      creatorId: userA.id,
    });
    projA = await projectRepo.createProject({
      workspaceId: wsA.id,
      name: 'RLS Project A',
      key: 'RLSA',
      creatorId: userA.id,
    });
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should verify transaction-scoped tenant context (SET LOCAL) reverts on transaction end', async () => {
    const client = await pool.connect();
    try {
      // Begin transaction
      await client.query('BEGIN');
      await client.query(`SET LOCAL app.current_workspace_id = '${wsA.id}'`);

      const resInTx = await client.query(
        `SELECT current_setting('app.current_workspace_id', true) AS setting`
      );
      expect(resInTx.rows[0].setting).toBe(wsA.id);

      await client.query('COMMIT');

      // After COMMIT, session variable must revert (not leak across pooled client)
      const resPostCommit = await client.query(
        `SELECT current_setting('app.current_workspace_id', true) AS setting`
      );
      expect(resPostCommit.rows[0].setting).toBe('');
    } finally {
      client.release();
    }
  });

  it('2. should verify negative test: missing or incorrect tenant context returns 0 rows under tenant filter predicate', async () => {
    const client = await pool.connect();
    try {
      // Simulated RLS evaluation predicate: WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
      await client.query('BEGIN');

      // Case A: Missing context (empty setting)
      const resEmpty = await client.query(`
        SELECT * FROM projects
        WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
      `);
      expect(resEmpty.rows.length).toBe(0);

      // Case B: Incorrect context (foreign workspace UUID)
      const fakeWsId = '00000000-0000-0000-0000-000000000000';
      await client.query(`SET LOCAL app.current_workspace_id = '${fakeWsId}'`);
      const resWrong = await client.query(`
        SELECT * FROM projects
        WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
      `);
      expect(resWrong.rows.length).toBe(0);

      // Case C: Valid matching context
      await client.query(`SET LOCAL app.current_workspace_id = '${wsA.id}'`);
      const resValid = await client.query(`
        SELECT * FROM projects
        WHERE workspace_id = NULLIF(current_setting('app.current_workspace_id', true), '')::uuid
      `);
      expect(resValid.rows.length).toBe(1);
      expect(resValid.rows[0].id).toBe(projA.id);

      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
