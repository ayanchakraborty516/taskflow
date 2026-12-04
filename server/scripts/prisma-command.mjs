import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEnvironment, databaseTarget, verifyBackup, serverRoot } from './database-tools.mjs';

try {
  const [command, ...args] = process.argv.slice(2);
  if (!['generate', 'validate', 'status', 'deploy'].includes(command)) throw new Error('Supported Prisma commands: generate, validate, status, deploy.');
  loadEnvironment();
  if (['generate', 'validate'].includes(command)) {
    // These commands only generate/validate code and never access a database.
    process.env.DATABASE_URL ||= 'postgresql://postgres@127.0.0.1:5432/taskflow';
    process.env.DIRECT_URL ||= process.env.DATABASE_URL;
  } else {
    const target = databaseTarget();
    process.env.DIRECT_URL = target.direct.href;
    if (command === 'deploy' && target.production) {
      if (!args.includes('--approve-production')) throw new Error('Production migrations require explicit owner authorization, then --approve-production --backup <path>.');
      const backupIndex = args.indexOf('--backup');
      verifyBackup(backupIndex >= 0 ? args[backupIndex + 1] : null, target);
    }
  }
  const prismaArgs = ['status', 'deploy'].includes(command) ? ['migrate', command] : [command];
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url)), ...prismaArgs], {
    cwd: serverRoot, env: process.env, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  // Prisma diagnostics can include connection strings: redact before displaying.
  const redact = (value = '') => value.replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED_DATABASE_URL]');
  if (result.stdout) process.stdout.write(redact(result.stdout));
  if (result.stderr) process.stderr.write(redact(result.stderr));
  if (result.error) throw new Error('Could not launch Prisma. Run npm ci and check the Node.js installation.');
  process.exitCode = result.status ?? 1;
} catch (error) { console.error(error.message); process.exitCode = 1; }
