import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { databaseTarget, verifyBackup, migrationChecksums, fileChecksum, root } from '../scripts/database-tools.mjs';
import { assertMigrationsApplied } from '../src/database/migration-state.js';
import prisma from '../src/database/prisma.client.js';

describe('Database release safety', () => {
  const environment = { ...process.env };
  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://user:secret@ep-test-pooler.us-east-2.aws.neon.tech/taskflow?sslmode=require';
    process.env.DIRECT_URL = 'postgresql://user:secret@ep-test.us-east-2.aws.neon.tech/taskflow?sslmode=require';
    process.env.NODE_ENV = 'production';
  });
  afterEach(() => {
    for (const key of ['DATABASE_URL', 'DIRECT_URL', 'NODE_ENV']) {
      if (environment[key] === undefined) delete process.env[key];
      else process.env[key] = environment[key];
    }
  });

  test('Neon migrations require TLS, an explicit direct URL, and matching endpoints', () => {
    expect(databaseTarget().production).toBe(true);
    process.env.DIRECT_URL = process.env.DATABASE_URL;
    expect(() => databaseTarget()).toThrow(/unpooled/);
    process.env.DIRECT_URL = 'postgresql://user:secret@ep-test.us-east-2.aws.neon.tech/taskflow';
    expect(() => databaseTarget()).toThrow(/TLS/);
    process.env.DIRECT_URL = 'postgresql://user:secret@ep-other.us-east-2.aws.neon.tech/taskflow?sslmode=require';
    expect(() => databaseTarget()).toThrow(/same database/);
    delete process.env.DIRECT_URL;
    expect(() => databaseTarget()).toThrow(/explicitly/);
  });

  test('the production migrate command refuses to run before authorization', () => {
    const result = spawnSync(process.execPath, ['server/scripts/prisma-command.mjs', 'deploy'], { cwd: root, env: process.env, encoding: 'utf8', windowsHide: true });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('explicit owner authorization');
    expect(result.stderr).not.toContain('user:secret');
  });

  test('startup refuses pending migrations without modifying the database', async () => {
    await expect(assertMigrationsApplied(prisma)).resolves.toBeUndefined();
    await expect(assertMigrationsApplied(prisma, ['unapproved_new_migration'])).rejects.toThrow(/pending/);
  });

  test('backup gate rejects tampering, another database, stale backups and changed migrations', () => {
    const directory = path.join(root, '.tmp', 'backup-guard-tests');
    fs.mkdirSync(directory, { recursive: true });
    const filename = path.join(directory, `${crypto.randomUUID()}.dump`);
    fs.writeFileSync(filename, 'test archive fixture');
    const target = databaseTarget();
    const manifest = { createdAt: new Date().toISOString(), databaseFingerprint: target.fingerprint,
      sha256: fileChecksum(filename), archiveValidated: true, migrations: migrationChecksums() };
    const save = (changes = {}) => fs.writeFileSync(`${filename}.json`, JSON.stringify({ ...manifest, ...changes }));
    save();
    expect(verifyBackup(filename, target)).toBe(filename);
    expect(() => verifyBackup(filename, { ...target, fingerprint: 'another-database' })).toThrow(/verification/);
    save({ createdAt: '2020-01-01T00:00:00Z' });
    expect(() => verifyBackup(filename, target)).toThrow(/verification/);
    save({ migrations: [] });
    expect(() => verifyBackup(filename, target)).toThrow(/Migration files changed/);
    save();
    fs.appendFileSync(filename, 'tampered');
    expect(() => verifyBackup(filename, target)).toThrow(/verification/);
  });
});
