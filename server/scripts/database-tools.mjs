import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const serverRoot = path.join(root, 'server');
export const isLocal = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export function loadEnvironment() {
  dotenv.config({ path: path.join(serverRoot, '.env') });
  dotenv.config({ path: path.join(root, '.env') });
}

export function databaseTarget({ requireDirect = true } = {}) {
  let runtime;
  try {
    runtime = new URL(process.env.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(runtime.protocol)) throw new Error();
  } catch { throw new Error('Set a valid PostgreSQL DATABASE_URL in the environment.'); }
  const production = process.env.NODE_ENV === 'production' || !isLocal(runtime);
  if (requireDirect && production && !process.env.DIRECT_URL) {
    throw new Error('Set the unpooled DIRECT_URL explicitly for production database operations.');
  }
  let direct;
  try {
    direct = new URL(process.env.DIRECT_URL || runtime.href);
    if (!['postgres:', 'postgresql:'].includes(direct.protocol)) throw new Error();
  } catch { throw new Error('DIRECT_URL must be a PostgreSQL connection URL.'); }
  const canonicalHost = (url) => url.hostname.replace(/-pooler(?=\.)/, '');
  if (canonicalHost(runtime) !== canonicalHost(direct) || runtime.pathname !== direct.pathname || (runtime.searchParams.get('schema') || 'public') !== (direct.searchParams.get('schema') || 'public')) {
    throw new Error('DATABASE_URL and DIRECT_URL must address the same database and schema.');
  }
  if (requireDirect && direct.hostname.includes('-pooler.')) throw new Error('DIRECT_URL must use the unpooled Neon endpoint.');
  if (production && !isLocal(direct) && !['require', 'verify-ca', 'verify-full'].includes(direct.searchParams.get('sslmode'))) {
    throw new Error('The production direct connection must require TLS (sslmode=require or verify-full).');
  }
  return {
    direct,
    production,
    fingerprint: crypto.createHash('sha256').update(`${canonicalHost(direct)}:${direct.port || '5432'}${direct.pathname}?schema=${direct.searchParams.get('schema') || 'public'}`).digest('hex'),
  };
}

export function migrationChecksums() {
  const directory = path.join(serverRoot, 'prisma', 'migrations');
  return fs.readdirSync(directory).sort().filter((name) => fs.existsSync(path.join(directory, name, 'migration.sql'))).map((name) => ({
    name,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(directory, name, 'migration.sql'))).digest('hex'),
  }));
}

export function fileChecksum(filename) {
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(filename, 'r');
  try {
    let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytes));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

export function pgEnvironment(url) {
  // Credentials stay in the child environment, never the command line or logs.
  return { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE: url.searchParams.get('sslmode') || 'prefer', PGCONNECT_TIMEOUT: '30' };
}

export function runPg(command, args, env) {
  const executable = process.env.PG_BIN ? path.join(process.env.PG_BIN, `${command}${process.platform === 'win32' ? '.exe' : ''}`) : command;
  const result = spawnSync(executable, args, { env, encoding: 'utf8', windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${command} failed; check PostgreSQL client installation, permissions, network access, and server/client versions. No credentials were logged.`);
  return result.stdout;
}

export function verifyBackup(filename, target) {
  if (!filename) throw new Error('Production migration requires --backup <verified .dump path>.');
  const backup = path.resolve(filename);
  const manifest = JSON.parse(fs.readFileSync(`${backup}.json`, 'utf8'));
  const age = Date.now() - Date.parse(manifest.createdAt);
  if (!Number.isFinite(age) || age < 0 || age > 24 * 60 * 60 * 1000 || manifest.databaseFingerprint !== target.fingerprint || manifest.sha256 !== fileChecksum(backup) || !manifest.archiveValidated) {
    throw new Error('Backup verification failed: require an intact backup of this database from the last 24 hours.');
  }
  if (JSON.stringify(manifest.migrations) !== JSON.stringify(migrationChecksums())) throw new Error('Migration files changed after the backup; review the changes and create a fresh backup.');
  return backup;
}
