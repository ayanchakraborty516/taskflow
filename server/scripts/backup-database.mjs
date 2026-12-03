import fs from 'node:fs';
import path from 'node:path';
import { root, loadEnvironment, databaseTarget, pgEnvironment, runPg, fileChecksum, migrationChecksums } from './database-tools.mjs';

try {
  loadEnvironment();
  const target = databaseTarget();
  const directory = path.join(root, '.backups');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, `taskflow-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
  // Reserve a private, unique file before pg_dump writes into it.
  fs.closeSync(fs.openSync(filename, 'wx', 0o600));
  runPg('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--file', filename], pgEnvironment(target.direct));
  const archive = runPg('pg_restore', ['--list', filename], process.env);
  if (!archive.includes('Archive created at')) throw new Error('The backup archive could not be validated.');
  const manifest = { createdAt: new Date().toISOString(), databaseFingerprint: target.fingerprint,
    sha256: fileChecksum(filename), bytes: fs.statSync(filename).size, archiveValidated: true,
    migrations: migrationChecksums() };
  fs.writeFileSync(`${filename}.json`, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`Backup created and archive verified: ${filename}`);
  console.log(`SHA-256: ${manifest.sha256}. Keep the archive and manifest private; a restore rehearsal is still required.`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
