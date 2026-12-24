import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migrationDatabaseUrl, resolveDatabaseUrl, toPrismaMysqlUrl } from '@/lib/database-url';
beforeEach(() => {
  // Isolate from CI runner DATABASE_PROVIDER so URL validation tests exercise their own branch.
  vi.stubEnv('DATABASE_PROVIDER', undefined);
});
afterEach(() => vi.unstubAllEnvs());
it('resolves relative local SQLite but requires an explicit stable production path', () => {
  vi.stubEnv('DATABASE_URL', undefined);
  vi.stubEnv('NODE_ENV', 'development');
  expect(resolveDatabaseUrl(undefined, '/check')).toBe('file:/check/db/custom.db');
  vi.stubEnv('NODE_ENV', 'production');
  expect(() => resolveDatabaseUrl()).toThrow('required');
  expect(() => resolveDatabaseUrl('file:./db/custom.db')).toThrow('absolute');
  expect(resolveDatabaseUrl('file:/var/data/live.db')).toBe('file:/var/data/live.db');
});
it('refuses remote dev databases without explicit opt-in and never echoes URLs', () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('ALAMINN_ALLOW_DEVELOPMENT_NETWORK_DB', undefined);
  const candidate = 'mysql://fixture:private@database.example.invalid/integration';
  expect(() => resolveDatabaseUrl(candidate)).toThrow('explicit opt-in');
  expect(resolveDatabaseUrl('mysql://fixture:private@127.0.0.1/integration')).toContain('/integration');
  vi.stubEnv('ALAMINN_ALLOW_DEVELOPMENT_NETWORK_DB', '1');
  expect(resolveDatabaseUrl(candidate)).toBe(candidate);
  expect(resolveDatabaseUrl(candidate + '?ssl=true&connection_limit=5&charset=utf8mb4'))
    .toBe(candidate + '?ssl=true&connection_limit=5&charset=utf8mb4');
  expect(() => resolveDatabaseUrl(candidate + '?unknown_option=1')).toThrow('URL options');
  expect(() => resolveDatabaseUrl(candidate.replace(/^mysql:/, 'mysqls:') + '?sslmode=disable'))
    .toThrow('requires TLS');
  expect(resolveDatabaseUrl(candidate.replace(/^mysql:/, 'mysqls:'))).toContain('mysqls://');
});
it('keeps migration history tied to the selected provider', () => {
  vi.stubEnv('DATABASE_URL', 'file:/tmp/disposable.sqlite');
  expect(migrationDatabaseUrl('sqlite')).toBe('file:/tmp/disposable.sqlite');
  expect(() => migrationDatabaseUrl('mysql')).toThrow('selected Prisma migration provider');
});
it('normalizes runtime mysqls:// and adapter-only options for Prisma migrations', () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('DATABASE_URL', 'mysqls://app:p%40ss%3Aword@127.0.0.1:3306/alaminn?connection_limit=5&charset=utf8mb4&sslmode=verify_ca');
  const migrated = migrationDatabaseUrl('mysql');
  expect(migrated).toContain('mysql://app:p%40ss%3Aword@127.0.0.1:3306/alaminn');
  expect(migrated).toContain('connection_limit=5');
  expect(migrated).toContain('sslaccept=strict');
  expect(migrated).not.toContain('charset=');
  expect(migrated).not.toContain('sslmode=');
  expect(toPrismaMysqlUrl('mysql://app:p%40ss@127.0.0.1/alaminn')).toBe('mysql://app:p%40ss@127.0.0.1/alaminn');
});
