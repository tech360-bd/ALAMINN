import { backup, DatabaseSync } from 'node:sqlite';
import { createWriteStream, createReadStream } from 'node:fs';
import { chmod, link, mkdtemp, rm, stat } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip, createGunzip } from 'node:zlib';
import { once } from 'node:events';
import { auditMaria, auditSqlite, mariadbOptions, mariadbQuery } from './database-catalog.mjs';

const [output, approval, ...extra] = process.argv.slice(2);
const source = (process.env.DATABASE_URL ?? '').trim();

function failPreflight(message) {
  const sanitized = message.replace(/\/\/[^/\s:@]*:[^/\s@]*@/g, '//***@');
  console.error(
    `${process.env.GITHUB_ACTIONS === 'true' ? '::error::' : ''}Database backup failed during preflight (Error: ${sanitized}); release must not continue.`,
  );
  process.exit(1);
}

if (extra.length || !output) {
  failPreflight(
    'Specify a single output prefix (e.g. node scripts/release-backup.mjs storage/backups/pre-release --approved)',
  );
}
if (!source) {
  failPreflight(
    'DATABASE_URL is not set. This script does not auto-load .env.config; export DATABASE_URL (and BACKUP_VERIFY_DATABASE_URL for MySQL/MariaDB) or invoke via deploy/cron/backup.sh',
  );
}
if ((process.env.NODE_ENV === 'production' || source.startsWith('mysql:')) && approval !== '--approved') {
  failPreflight('Production or network database backups require the explicit --approved flag');
}

const parentDir = dirname(output);
try {
  const info = await stat(parentDir);
  if (!info.isDirectory()) {
    failPreflight(`Backup destination parent is not a directory: ${parentDir}`);
  }
} catch (error) {
  if (error && error.code === 'ENOENT') {
    failPreflight(`Backup destination directory does not exist (create it first with mkdir -p ${parentDir})`);
  }
  failPreflight(`Cannot access backup destination directory ${parentDir}`);
}

const temp = await mkdtemp(join(parentDir, '.predeploy-backup-'));
const pending = join(temp, 'pending');

function requireBinary(program) {
  const probe = spawnSync(program, ['--version'], { stdio: 'ignore' });
  if (probe.error && (probe.error.code === 'ENOENT' || probe.error.code === 'EACCES')) {
    throw new Error(
      `Required binary "${program}" is not executable on PATH (install MariaDB client tools; mysql/mysqldump are not substituted automatically)`,
    );
  }
}

async function transfer(program, config, args, stream, dump) {
  const child = spawn(program, [...config.args, ...args], { env: config.env, stdio: [dump ? 'ignore' : 'pipe', dump ? 'pipe' : 'ignore', 'ignore'] });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 10 * 60_000);
  timeout.unref();
  const done = once(child, 'close').then(([code]) => { if (code !== 0) throw new Error(`${program} failed`); });
  try {
    await Promise.all([done, dump ? pipeline(child.stdout, createGzip(), stream) : pipeline(stream, createGunzip(), child.stdin)]);
  } catch (error) {
    child.kill();
    throw error;
  } finally { clearTimeout(timeout); }
}

async function publish(suffix) {
  await chmod(pending, 0o600);
  // Hard-link atomically without replacing any existing verified backup.
  await link(pending, `${output}.${suffix}`);
}

let stage = 'source validation';
try {
  if (source.startsWith('file:/')) {
    const filePath = source.slice(5);
    if (!(await stat(filePath)).isFile()) throw new Error('SQLite source must be an existing file');
    const live = new DatabaseSync(filePath, { readOnly: true });
    stage = 'SQLite backup creation';
    try { await backup(live, pending); } finally { live.close(); }
    stage = 'SQLite restore verification';
    const check = auditSqlite(pending);
    if (!check.integrityOk || check.invalidFKs || !check.tables.includes('User')) throw new Error('SQLite backup integrity or schema check failed');
    stage = 'SQLite artifact publication';
    await publish('sqlite');
    console.log('SQLite backup creation and integrity verification succeeded.');
  } else {
    const live = mariadbOptions(source);
    const verifyRaw = (process.env.BACKUP_VERIFY_DATABASE_URL ?? '').trim();
    if (!verifyRaw) {
      throw new Error(
        'BACKUP_VERIFY_DATABASE_URL is required for MariaDB/MySQL restore verification (must point to a separate, empty alaminn_backup_verify_* database; it does not default to DATABASE_URL)',
      );
    }
    const scratch = mariadbOptions(verifyRaw);
    // A dedicated, empty database and a distinct restricted account are required for restore testing.
    // The database is never cleared by this script. Operators provision a fresh scratch target for each run.
    if (scratch.database === live.database) {
      throw new Error('BACKUP_VERIFY_DATABASE_URL must not target the production DATABASE_URL database');
    }
    if (!scratch.database.startsWith('alaminn_backup_verify_')) {
      throw new Error('BACKUP_VERIFY_DATABASE_URL database name must start with alaminn_backup_verify_');
    }
    if (!scratch.username || scratch.username === live.username) {
      throw new Error('BACKUP_VERIFY_DATABASE_URL must use a distinct restricted database user');
    }
    stage = 'required binaries';
    requireBinary('mariadb');
    requireBinary('mariadb-dump');
    stage = 'scratch grants';
    const grants = mariadbQuery(scratch, 'SHOW GRANTS;', { raw: true }).flat();
    // In schema-level MariaDB grants, an unescaped underscore is a wildcard.
    const literalSchema = scratch.database.replaceAll('_', '\\_');
    const scope = ` ON \`${literalSchema}\`.* TO `;
    if (!grants.some((grant) => grant.includes(scope)) || grants.some((grant) =>
      grant.includes('WITH GRANT OPTION') || (!grant.startsWith('GRANT USAGE ON *.* TO ') &&
        (!/^GRANT [A-Z ,]+ ON /.test(grant) || !grant.slice(0, grant.indexOf(' TO ') + 4).endsWith(scope))))) {
      throw new Error('Scratch account must not have privileges outside its verification database');
    }
    stage = 'scratch emptiness';
    if (mariadbQuery(scratch, 'SHOW FULL TABLES;').length) throw new Error('Scratch restore database must be empty');
    stage = 'source metadata';
    const expected = auditMaria(live, { deep: false });
    stage = 'backup creation (MariaDB dump)';
    await transfer('mariadb-dump', live, ['--single-transaction', '--quick', '--skip-lock-tables', '--no-tablespaces', '--hex-blob', live.database], createWriteStream(pending, { mode: 0o600 }), true);
    stage = 'restore verification (scratch import)';
    await transfer('mariadb', scratch, [scratch.database], createReadStream(pending), false);
    stage = 'restore verification (catalog audit)';
    const restored = auditMaria(scratch);
    if (!restored.integrityOk || restored.invalidFKs || !restored.tables.includes('User') || restored.schemaDigest !== expected.schemaDigest) {
      throw new Error('MariaDB scratch integrity or catalog mismatch');
    }
    console.log(`Verified restored MariaDB catalog, integrity and references for ${restored.tables.length} tables.`);
    stage = 'MariaDB artifact publication';
    await publish('sql.gz');
  }
  console.log('Database backup created and independently reopened or restored.');
} catch (error) {
  // A scheduled backup has to be diagnosable from the cron log alone, so the
  // reason is reported. Only the first line is used and any userinfo in a
  // URL is masked, so a connection string can never reach the log.
  const detail = error instanceof Error
    ? `${error.name}${error.code ? ` ${error.code}` : ''}: ${error.message.split('\n')[0].replace(/\/\/[^/\s:@]*:[^/\s@]*@/g, '//***@')}`
    : 'unknown error';
  console.error(`${process.env.GITHUB_ACTIONS === 'true' ? '::error::' : ''}Database backup failed during ${stage} (${detail}); release must not continue.`);
  process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
