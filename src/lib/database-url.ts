import path from 'node:path';

const MYSQL_SCHEMES = new Set(['mysql:', 'mysqls:']);
const LIBSQL_SCHEMES = new Set(['libsql:', 'http:', 'https:']);

/**
 * URL options understood by `createDriverAdapter` in `src/lib/prisma-adapter.ts`.
 * Unknown parameters are rejected so typos fail closed instead of being silently
 * ignored (and so secrets cannot be smuggled through arbitrary query strings).
 */
const ALLOWED_MYSQL_OPTIONS = new Set([
  'connection_limit',
  'pool_timeout',
  'connect_timeout',
  'socket_timeout',
  'socket',
  'socketPath',
  'charset',
  'ssl',
  'sslca',
  'sslrootcert',
  'sslmode',
  'ssl-mode',
]);

function assertSupportedMysqlOptions(url: URL): void {
  if (url.hash) {
    throw new Error('MariaDB URL fragments are not supported');
  }
  const unknown = [...url.searchParams.keys()].filter((key) => !ALLOWED_MYSQL_OPTIONS.has(key));
  if (unknown.length > 0) {
    throw new Error(`Unsupported MariaDB URL options: ${unknown.join(', ')}`);
  }
  if (url.protocol === 'mysqls:') {
    const tlsDisabled =
      url.searchParams.get('ssl') === 'false' ||
      url.searchParams.get('ssl') === '0' ||
      ['disable', 'disabled'].includes((url.searchParams.get('sslmode') || url.searchParams.get('ssl-mode') || '').toLowerCase());
    if (tlsDisabled) {
      throw new Error('mysqls:// requires TLS; remove the SSL disable option');
    }
  }
}

export function resolveDatabaseUrl(raw = process.env.DATABASE_URL, cwd = process.cwd()): string {
  const mode = process.env.NODE_ENV;
  const declaredProvider = process.env.DATABASE_PROVIDER?.trim().toLowerCase();
  if (declaredProvider && declaredProvider !== 'sqlite' && declaredProvider !== 'mysql') {
    throw new Error('Unsupported DATABASE_PROVIDER; expected "sqlite" or "mysql"');
  }
  const source = raw?.trim() || (mode === 'production' ? '' : 'file:./db/custom.db');
  if (!source) throw new Error('DATABASE_URL is required in production');
  if (source.startsWith('file:')) {
    if (declaredProvider === 'mysql') {
      throw new Error('DATABASE_URL does not match DATABASE_PROVIDER=mysql');
    }
    const file = source.slice(5);
    if (!file || /[\u0000\r\n?#]/.test(file) || (mode === 'production' && !path.isAbsolute(file))) {
      throw new Error('Specify a database file path; production requires an absolute path');
    }
    return `file:${path.resolve(cwd, file)}`;
  }
  let url: URL;
  try { url = new URL(source); } catch { throw new Error('Invalid DATABASE_URL'); }
  const isMysql = MYSQL_SCHEMES.has(url.protocol);
  if ((!isMysql && !LIBSQL_SCHEMES.has(url.protocol)) || !url.hostname) throw new Error('Unsupported database URL');
  if (declaredProvider === 'sqlite' && isMysql) {
    throw new Error('DATABASE_URL does not match DATABASE_PROVIDER=sqlite (set DATABASE_PROVIDER=mysql as an explicit opt-in)');
  }
  if (declaredProvider === 'mysql' && !isMysql) {
    throw new Error('DATABASE_URL does not match DATABASE_PROVIDER=mysql');
  }
  if (isMysql) {
    assertSupportedMysqlOptions(url);
    if (!url.username || url.pathname.length < 2) {
      throw new Error('MariaDB connection requires an explicit user and database');
    }
  }
  if (mode !== 'production' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      process.env.ALAMINN_ALLOW_DEVELOPMENT_NETWORK_DB !== '1') {
    throw new Error('Remote development database requires explicit opt-in');
  }
  return source;
}

/** Query options accepted by the Prisma MySQL CLI connector. */
const PRISMA_MYSQL_OPTIONS = new Set([
  'connection_limit',
  'pool_timeout',
  'connect_timeout',
  'socket_timeout',
  'socket',
  'sslaccept',
  'sslcert',
  'sslkey',
  'sslca',
  'sslcapath',
  'sslcrl',
]);

/**
 * Convert the runtime adapter URL (`mysqls://` + adapter options) into a URL
 * the Prisma CLI migration engine understands. Runtime TLS intent is expressed
 * as `sslaccept=strict`; adapter-only options are stripped rather than handed
 * to Prisma where unknown parameters are rejected.
 */
export function toPrismaMysqlUrl(source: string): string {
  const url = new URL(source);
  const requiresTls =
    url.protocol === 'mysqls:' ||
    url.searchParams.get('ssl') === 'true' ||
    url.searchParams.get('ssl') === '1' ||
    ['require', 'required', 'verify_ca', 'verify_identity', 'verify-full'].includes(
      (url.searchParams.get('sslmode') || url.searchParams.get('ssl-mode') || '').toLowerCase(),
    );
  url.protocol = 'mysql:';
  for (const key of [...url.searchParams.keys()]) {
    if (!PRISMA_MYSQL_OPTIONS.has(key)) url.searchParams.delete(key);
  }
  if (requiresTls && !url.searchParams.has('sslcert') && !url.searchParams.has('sslca')) {
    url.searchParams.set('sslaccept', 'strict');
  }
  return url.toString();
}

export function migrationDatabaseUrl(provider: 'sqlite' | 'mysql'): string {
  const url = resolveDatabaseUrl();
  const isMysqlUrl = MYSQL_SCHEMES.has(new URL(url).protocol);
  if (provider === 'sqlite' ? !url.startsWith('file:') : !isMysqlUrl) {
    throw new Error('DATABASE_URL does not match the selected Prisma migration provider');
  }
  if (process.env.NODE_ENV === 'production' && process.argv.some((arg) => ['push', 'reset', 'seed', 'dev', 'deploy'].includes(arg))) {
    throw new Error('Use the approved packaged release workflow for production migrations');
  }
  return provider === 'mysql' ? toPrismaMysqlUrl(url) : url;
}
