import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getTestDatabaseUrl } from '../src/config/test-database.config.js';

const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url)), 'migrate', 'deploy'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: getTestDatabaseUrl(), DIRECT_URL: getTestDatabaseUrl() },
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
