// Migration-only config for packaged releases and production containers (`NODE_ENV=production`).
// Supports both SQLite (`file:/abs/path.db`) and MySQL/MariaDB (`mysql://user:pass@host:3306/db`)
// while enforcing `DATABASE_PROVIDER` alignment and fail-closed validation.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Match src/lib/load-env.ts, server.js, and scripts/check-env.mjs precedence:
//   process.env > .env.config.local > .env.config
// Legacy .env.local / .env are loaded ONLY when neither canonical file exists.
// Partial override files (e.g. .env.config.local without DATABASE_URL) merge
// with lower-priority files without overwriting already-defined keys.
function loadReleaseEnvFiles() {
  const cwd = process.cwd();
  const canonical = ['.env.config.local', '.env.config'];
  const legacy = ['.env.local', '.env'];
  const hasCanonical = canonical.some((candidate) => fs.existsSync(path.resolve(cwd, candidate)));
  const candidates = hasCanonical ? canonical : [...canonical, ...legacy];

  for (const candidate of candidates) {
    const full = path.resolve(cwd, candidate);
    if (!fs.existsSync(full)) continue;
    const parsed = dotenv.parse(fs.readFileSync(full, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (process.env[k] === undefined) process.env[k] = v;
    }
  }
}

loadReleaseEnvFiles();

const url = (process.env.DATABASE_URL ?? '').trim();
const declaredProvider = (process.env.DATABASE_PROVIDER ?? '').trim().toLowerCase();
if (declaredProvider && declaredProvider !== 'sqlite' && declaredProvider !== 'mysql') {
  throw new Error('Unsupported DATABASE_PROVIDER; expected "sqlite" or "mysql"');
}

const isMysqlScheme = /^mysqls?:\/\//i.test(url);
const sqlite = url.startsWith('file:/') && !/[\u0000\r\n?#]/.test(url.slice(5));
if (!isMysqlScheme && !sqlite) {
  throw new Error('Release requires an explicit absolute SQLite (file:/...) or MySQL (mysql:// or mysqls://...) DATABASE_URL');
}
if (declaredProvider === 'mysql' && !isMysqlScheme) {
  throw new Error('DATABASE_URL does not match DATABASE_PROVIDER=mysql');
}
if (declaredProvider === 'sqlite' && !sqlite) {
  throw new Error('DATABASE_URL does not match DATABASE_PROVIDER=sqlite');
}

let prismaUrl = url;
if (isMysqlScheme) {
  if (/__db_(?:user|password|name|host)__|change[-_]?me|<replace[-_]?with/i.test(url)) {
    throw new Error('DATABASE_URL contains an unreplaced template placeholder');
  }
  const parsed = new URL(url);
  if (!parsed.username || parsed.pathname.length < 2 || parsed.hash) {
    throw new Error('MariaDB connection requires an explicit user and database');
  }
  const unknown = [...parsed.searchParams.keys()].filter((k) =>
    !['connection_limit', 'pool_timeout', 'connect_timeout', 'socket_timeout', 'socket',
      'socketPath', 'charset', 'ssl', 'sslca', 'sslrootcert', 'sslmode', 'ssl-mode',
      'sslaccept', 'sslcert', 'sslkey', 'sslcapath', 'sslcrl'].includes(k));
  if (unknown.length) throw new Error(`Unsupported MariaDB URL options: ${unknown.join(', ')}`);
  const requiresTls = parsed.protocol === 'mysqls:' || parsed.searchParams.get('ssl') === 'true' ||
    parsed.searchParams.get('ssl') === '1' ||
    ['require', 'required', 'verify_ca', 'verify_identity', 'verify-full'].includes(
      (parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl-mode') || '').toLowerCase());
  parsed.protocol = 'mysql:';
  for (const key of [...parsed.searchParams.keys()]) {
    if (!['connection_limit', 'pool_timeout', 'connect_timeout', 'socket_timeout', 'socket',
      'sslaccept', 'sslcert', 'sslkey', 'sslca', 'sslcapath', 'sslcrl'].includes(key)) {
      parsed.searchParams.delete(key);
    }
  }
  if (requiresTls && !parsed.searchParams.has('sslcert') && !parsed.searchParams.has('sslca')) {
    parsed.searchParams.set('sslaccept', 'strict');
  }
  prismaUrl = parsed.toString();
}

const releaseConfig = {
  schema: isMysqlScheme ? './prisma/schema.mysql.prisma' : './prisma/schema.prisma',
  datasource: { url: prismaUrl },
  migrations: { path: isMysqlScheme ? './prisma/migrations/mysql' : './prisma/migrations/sqlite' },
};

export default releaseConfig;
