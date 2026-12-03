import fs from 'node:fs';

const migrations = new URL('../../prisma/migrations/', import.meta.url);
const expectedMigrations = fs.readdirSync(migrations).filter((name) => fs.existsSync(new URL(`${name}/migration.sql`, migrations)));

// Read-only startup gate. Automatic code deployments never apply schema changes.
export async function assertMigrationsApplied(client, expected = expectedMigrations) {
  let history;
  try {
    history = await client.$queryRaw`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
  } catch {
    throw new Error('Database migration history is unavailable. Back up and review the database before approving production migrations.');
  }
  const applied = new Set(history.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name));
  if (history.some((row) => !row.finished_at && !row.rolled_back_at) || expected.some((name) => !applied.has(name))) {
    throw new Error('Database migrations are pending or failed. Apply reviewed migrations through the approved backup workflow before deploying this release.');
  }
}
