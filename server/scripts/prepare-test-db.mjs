import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getTestDatabaseUrl } from '../src/config/test-database.config.js';

// A clean install may not find this workspace's schema during postinstall.
// Generate explicitly before tests import PrismaClient, then migrate only the test database.
for (const command of [['generate'], ['migrate', 'deploy']]) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url)), ...command], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: getTestDatabaseUrl(), DIRECT_URL: getTestDatabaseUrl() },
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
