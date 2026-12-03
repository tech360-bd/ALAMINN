import { DatabaseSync } from "node:sqlite";

/**
 * Open the disposable SQLite database directly, for fixtures that cannot be
 * created through the API (a reset token with a known digest, an expired
 * staff code, an institution row with a chosen version).
 *
 * `node:sqlite` defaults to a busy timeout of 0 ms: any statement that meets
 * a lock held by the running application — libsql through Prisma holds the
 * write lock for the length of each transaction — fails instantly with
 * SQLITE_BUSY ("database is locked"). The API test files used to hit that on
 * a busy CI runner. Waiting for the lock, like any other SQLite client, makes
 * the fixture independent of what the server happens to be doing.
 *
 * Only ever used against the disposable database guarded by
 * `requireDisposableApi()`; never against a developer's or production data.
 */
export function openDisposableSqlite(): DatabaseSync {
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("file:")) {
    throw new Error("DATABASE_URL must point at the disposable SQLite file. Run npm run test:disposable.");
  }
  return new DatabaseSync(url.slice(5), { timeout: 15_000 });
}
