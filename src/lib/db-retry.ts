/**
 * Retry helper for transient database contention.
 * ----------------------------------------------
 * SQLite (the development, test and small-deployment provider) serialises
 * writers with file locks, and the libsql driver gives up after a fraction of
 * a second: a statement that collides with another writer — a second process
 * holding the lock, or a long-running transaction — fails with Prisma `P1008`
 * ("Operation has timed out", driver `SocketTimeout`) or `SQLITE_BUSY`
 * ("database is locked"). MariaDB reports the same class of problem as a
 * deadlock or lock-wait timeout (`P2034`).
 *
 * Without a retry, a request that merely arrived at the wrong moment answers
 * 500 even though the same statement would succeed a few hundred milliseconds
 * later. `withDbRetry` re-runs an IDEMPOTENT operation a few times with a
 * short backoff. It never retries constraint, validation or not-found errors:
 * only the codes and messages classified by `isTransientDbError`.
 */

const TRANSIENT_PRISMA_CODES = new Set(["P1008", "P2024", "P2034"]);

const TRANSIENT_PATTERN =
  /database is locked|SQLITE_BUSY|Operation has timed out|SocketTimeout|deadlock|lock wait timeout/i;

function errorText(error: unknown): string {
  if (!error || typeof error !== "object") return typeof error === "string" ? error : "";
  const e = error as {
    code?: unknown;
    message?: unknown;
    // node:sqlite reports the SQLite result code in `errstr` ("database is locked").
    errstr?: unknown;
    driverAdapterError?: { name?: unknown; message?: unknown } | null;
  };
  return [e.message, e.errstr, e.driverAdapterError?.name, e.driverAdapterError?.message]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

/**
 * True for errors that are expected to disappear on their own: lock
 * contention, lock-wait timeouts, deadlocks and connection-pool timeouts.
 */
export function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && TRANSIENT_PRISMA_CODES.has(code)) return true;
  return TRANSIENT_PATTERN.test(errorText(error));
}

export interface DbRetryOptions {
  /** Total number of attempts, including the first (default 4). */
  attempts?: number;
  /** Delay before the second attempt; doubles each time (default 50 ms). */
  baseDelayMs?: number;
  /** Upper bound for a single delay (default 400 ms). */
  maxDelayMs?: number;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Run `operation`, retrying transient database errors with exponential
 * backoff. The operation must be safe to repeat.
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: DbRetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? 4));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 50);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 400);

  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= attempts || !isTransientDbError(error)) throw error;
      await delay(Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)));
    }
  }
}
