import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  getTestPrisma,
  cleanTestDatabase,
  disconnectTestPrisma,
} from '../../helpers/db-test-client.js';
import {
  executeTransaction,
  isTransientDatabaseError,
} from '../../../src/database/transaction.js';

describe('Integration: Database Transaction Atomicity & Error Handling', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('1. should atomically roll back all mutations if any step inside the transaction fails', async () => {
    const userEmail = 'tx.user@example.com';
    const workspaceSlug = 'tx-ws';

    // Attempt a transaction where step 1 succeeds, but step 2 throws an error
    await expect(
      executeTransaction(
        async tx => {
          // Step 1: Create user
          const user = await tx.user.create({
            data: {
              email: userEmail,
              displayName: 'Transaction User',
            },
          });

          // Step 2: Create workspace with valid slug
          await tx.workspace.create({
            data: {
              name: 'Tx Workspace',
              slug: workspaceSlug,
              creatorId: user.id,
            },
          });

          // Step 3: Intentional error trigger (throw exception)
          throw new Error('Simulated business logic failure mid-transaction');
        },
        { client: prisma }
      )
    ).rejects.toThrow('Simulated business logic failure mid-transaction');

    // Verification: Neither user nor workspace must exist in database!
    const userInDb = await prisma.user.findUnique({ where: { email: userEmail } });
    const wsInDb = await prisma.workspace.findUnique({ where: { slug: workspaceSlug } });

    expect(userInDb).toBeNull();
    expect(wsInDb).toBeNull();
  });

  it('2. should commit all operations atomically when transaction succeeds', async () => {
    const userEmail = 'success.tx@example.com';
    const workspaceSlug = 'success-ws';

    const result = await executeTransaction(
      async tx => {
        const user = await tx.user.create({
          data: {
            email: userEmail,
            displayName: 'Success User',
          },
        });

        const ws = await tx.workspace.create({
          data: {
            name: 'Success Workspace',
            slug: workspaceSlug,
            creatorId: user.id,
          },
        });

        return { user, ws };
      },
      { client: prisma }
    );

    expect(result.user.id).toBeDefined();
    expect(result.ws.id).toBeDefined();

    // Verify both exist in DB
    const userInDb = await prisma.user.findUnique({ where: { email: userEmail } });
    const wsInDb = await prisma.workspace.findUnique({ where: { slug: workspaceSlug } });

    expect(userInDb).not.toBeNull();
    expect(wsInDb).not.toBeNull();
  });

  it('3. should correctly classify transient error codes and patterns', () => {
    // Deadlock and serialization failure
    expect(isTransientDatabaseError({ code: 'P2034' })).toBe(true);
    expect(isTransientDatabaseError({ code: 'P2024' })).toBe(true);
    expect(isTransientDatabaseError({ rawCode: '40P01' })).toBe(true);
    expect(isTransientDatabaseError({ rawCode: '40001' })).toBe(true);
    expect(
      isTransientDatabaseError({ message: 'deadlock detected between transactions' })
    ).toBe(true);

    // Permanent errors must return false
    expect(isTransientDatabaseError({ code: 'P2002' })).toBe(false); // unique violation
    expect(isTransientDatabaseError({ code: 'P2003' })).toBe(false); // foreign key violation
    expect(isTransientDatabaseError(new Error('Validation error: Invalid email'))).toBe(
      false
    );
  });
});
