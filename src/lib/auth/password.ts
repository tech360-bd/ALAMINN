/**
 * Password hashing — one policy for every identity domain.
 * ---------------------------------------------------
 * Command Center users (`User`) and staff (`StaffAccount`) share this module.
 *
 * Current format (written by `hashPassword`):
 *
 *     scrypt$2$<N>$<r>$<p>$<saltHex>$<hashHex>
 *
 * Legacy formats are verified with their original algorithm and flagged by
 * `needsPasswordRehash()` so the next successful login upgrades them:
 *
 *     scrypt$<saltHex>$<hashHex>   staff hashes, Node default cost (N=16384, r=8, p=1)
 *     $2a$/$2b$/$2y$<cost>$...     bcrypt (cost 12) from earlier builds
 *
 * Design notes:
 *   - `node:crypto.scrypt` runs on the libuv thread pool, so hashing never
 *     blocks the event loop. The previous bcryptjs `compareSync`/`hashSync`
 *     calls blocked the process for ~300 ms per login.
 *   - Work factors are configurable per deployment (PASSWORD_SCRYPT_N/R/P)
 *     and validated against hard bounds, so a typo cannot silently weaken or
 *     explode the cost. Defaults follow the OWASP scrypt minimum (N=2^17).
 *   - A semaphore bounds concurrent password operations (PASSWORD_MAX_CONCURRENCY)
 *     so a login storm cannot exhaust memory through queued scrypt buffers.
 *   - Verification is timing-safe and never reveals which account exists;
 *     callers pass `null` for a missing account and get an equivalent-cost
 *     comparison against a dummy hash.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { compare as bcryptCompare } from "bcryptjs";
import { env } from "@/lib/env";

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const KEYLEN = 64;
const SALT_BYTES = 16;
/** Hard cap on the password bytes fed to scrypt, independent of policy checks. */
const MAX_PASSWORD_BYTES = 1024;
/** Legacy staff hashes used Node's default scrypt parameters. */
const LEGACY_SCRYPT = { N: 16384, r: 8, p: 1 } as const;

export type PasswordHashParams = { N: number; r: number; p: number; maxmem: number };

/** Thrown when the password semaphore queue is full for longer than the timeout. */
export class PasswordBusyError extends Error {
  readonly code = "password_busy";
  constructor() {
    super("Password verification is busy. Try again shortly.");
    this.name = "PasswordBusyError";
  }
}

/** Extra memory head-room above the 128 * N * r working set required by scrypt. */
function maxmemFor(N: number, r: number): number {
  return 128 * N * r + 32 * 1024 * 1024;
}

function isHex(value: string): boolean {
  return value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value);
}

function isPowerOfTwo(value: number): boolean {
  return Number.isInteger(value) && value > 0 && (value & (value - 1)) === 0;
}

type ParsedHash =
  | {
      kind: "scrypt";
      N: number;
      r: number;
      p: number;
      salt: Buffer;
      /** Original salt text — only meaningful for the legacy 3-field format. */
      saltText: string;
      hash: Buffer;
      /** True for `scrypt$salt$hash`, which two earlier modules wrote with different salt encodings. */
      legacy: boolean;
    }
  | { kind: "bcrypt"; raw: string };

/**
 * Parse a stored hash. Returns null for anything malformed so callers treat
 * it exactly like a wrong password (never as a valid credential).
 */
export function parseStoredHash(stored: unknown): ParsedHash | null {
  if (typeof stored !== "string" || stored.length === 0 || stored.length > 512) return null;
  if (stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$")) {
    return { kind: "bcrypt", raw: stored };
  }
  const parts = stored.split("$");
  if (parts[0] !== "scrypt") return null;

  let N: number;
  let r: number;
  let p: number;
  let saltHex: string;
  let hashHex: string;
  const legacy = parts.length === 3;
  if (legacy) {
    // scrypt$<salt>$<hash>
    [, saltHex, hashHex] = parts;
    ({ N, r, p } = LEGACY_SCRYPT);
  } else if (parts.length === 7 && parts[1] === "2") {
    // scrypt$2$<N>$<r>$<p>$<salt>$<hash>
    N = Number(parts[2]);
    r = Number(parts[3]);
    p = Number(parts[4]);
    saltHex = parts[5];
    hashHex = parts[6];
  } else {
    return null;
  }

  // Reject parameters outside the supported envelope before allocating memory.
  const { passwordScryptMaxN } = env();
  if (!isPowerOfTwo(N) || N < 1024 || N > passwordScryptMaxN) return null;
  if (!Number.isInteger(r) || r < 1 || r > 32) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;
  if (!isHex(saltHex) || !isHex(hashHex)) return null;
  const salt = Buffer.from(saltHex, "hex");
  const hash = Buffer.from(hashHex, "hex");
  // The digest is always KEYLEN bytes. Rejecting other lengths stops a
  // truncated or padded stored value from being accepted as a credential.
  if (salt.length < 8 || salt.length > 64 || hash.length !== KEYLEN) return null;
  return { kind: "scrypt", N, r, p, salt, saltText: saltHex, hash, legacy };
}

// ─── Concurrency limiter ──────────────────────────────────────────────────
let active = 0;
const waiters: Array<{ resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }> = [];

async function withPasswordSlot<T>(operation: () => Promise<T>): Promise<T> {
  const { passwordMaxConcurrency, passwordQueueTimeoutMs } = env();
  const max = Number.isInteger(passwordMaxConcurrency) && passwordMaxConcurrency > 0 ? passwordMaxConcurrency : 4;
  const timeoutMs = Number.isInteger(passwordQueueTimeoutMs) && passwordQueueTimeoutMs > 0 ? passwordQueueTimeoutMs : 10_000;
  if (active >= max) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.findIndex((waiter) => waiter.timer === timer);
        if (index >= 0) waiters.splice(index, 1);
        reject(new PasswordBusyError());
      }, timeoutMs);
      waiters.push({ resolve, reject, timer });
    });
    // The slot was transferred to this waiter by the releasing operation.
  } else {
    active += 1;
  }
  try {
    return await operation();
  } finally {
    const next = waiters.shift();
    if (next) {
      // Hand the slot over directly so `active` never exceeds the limit.
      clearTimeout(next.timer);
      next.resolve();
    } else {
      active -= 1;
    }
  }
}

/** Number of password operations currently holding a slot (observability/tests). */
export function activePasswordOperations(): number {
  return active;
}

/** Parameters used for new hashes in this deployment. */
export function passwordHashParams(): PasswordHashParams {
  const { passwordScryptN, passwordScryptR, passwordScryptP } = env();
  for (const [name, value] of [
    ["passwordScryptN", passwordScryptN],
    ["passwordScryptR", passwordScryptR],
    ["passwordScryptP", passwordScryptP],
  ] as const) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(
        `Password hashing is not configured: env().${name} must be a positive integer (received ${String(value)}). ` +
          "If a test mocks @/lib/env, include the passwordScrypt* fields.",
      );
    }
  }
  return { N: passwordScryptN, r: passwordScryptR, p: passwordScryptP, maxmem: maxmemFor(passwordScryptN, passwordScryptR) };
}

/** Hash a password with the current policy. Never logs or returns the plaintext. */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password is required");
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new Error(`Password exceeds the ${MAX_PASSWORD_BYTES}-byte limit`);
  }
  const { N, r, p, maxmem } = passwordHashParams();
  const salt = randomBytes(SALT_BYTES);
  const hash = await withPasswordSlot(() => scrypt(password, salt, KEYLEN, { N, r, p, maxmem }));
  return `scrypt$2$${N}$${r}$${p}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Verify a password against any supported stored format. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== "string" || password.length === 0) return false;
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) return false;

  if (parsed.kind === "bcrypt") {
    // bcryptjs' async compare yields between rounds instead of blocking the
    // event loop for the whole computation (the old compareSync did).
    try {
      return await withPasswordSlot(() => bcryptCompare(password, parsed.raw) as Promise<boolean>);
    } catch (error) {
      // A full queue is a transient capacity problem, not a wrong password:
      // let it propagate so callers answer 503 instead of 401.
      if (error instanceof PasswordBusyError) throw error;
      return false;
    }
  }

  const derive = (salt: Buffer | string) =>
    withPasswordSlot(() =>
      scrypt(password, salt, parsed.hash.length, {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: maxmemFor(parsed.N, parsed.r),
      }),
    );
  const matches = (actual: Buffer) =>
    actual.length === parsed.hash.length && timingSafeEqual(actual, parsed.hash);

  try {
    if (matches(await derive(parsed.salt))) return true;
    if (!parsed.legacy) return false;
    // The legacy 3-field format was written by two modules: the staff module
    // hashed with the salt *bytes*, the executive module with the salt *text*.
    // Both must keep verifying until the hash is upgraded on next login.
    return matches(await derive(parsed.saltText));
  } catch (error) {
    if (error instanceof PasswordBusyError) throw error;
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;
let dummyHashParamsKey = "";

/**
 * A hash of an unguessable random secret, at the current cost. Used to give
 * "account does not exist" the same cost as "wrong password".
 */
export async function timingDummyHash(): Promise<string> {
  const { N, r, p } = passwordHashParams();
  const key = `${N}:${r}:${p}`;
  if (!dummyHashPromise || dummyHashParamsKey !== key) {
    dummyHashParamsKey = key;
    dummyHashPromise = hashPassword(randomBytes(32).toString("hex"));
  }
  return dummyHashPromise;
}

/**
 * Verify against a stored hash, or against an equivalent-cost dummy hash when
 * the account does not exist. Returns false in both failure cases.
 */
export async function verifyPasswordWithDummy(password: string, stored: string | null | undefined): Promise<boolean> {
  const hash = typeof stored === "string" && stored.length > 0 ? stored : await timingDummyHash();
  const ok = await verifyPassword(password, hash);
  return typeof stored === "string" && stored.length > 0 ? ok : false;
}

/**
 * True when the stored hash is not at least as strong as the current policy
 * (legacy format, or weaker parameters). Callers rehash after a successful
 * verification — the plaintext is only available at that moment.
 */
export function needsPasswordRehash(stored: string): boolean {
  const parsed = parseStoredHash(stored);
  if (!parsed || parsed.kind !== "scrypt") return true;
  const { N, r, p } = passwordHashParams();
  return parsed.N < N || parsed.r < r || parsed.p < p;
}

/** Test helper: drop the cached dummy hash (e.g. after changing parameters). */
export function _resetPasswordModuleState(): void {
  dummyHashPromise = null;
  dummyHashParamsKey = "";
  active = 0;
  for (const waiter of waiters.splice(0)) {
    clearTimeout(waiter.timer);
    waiter.reject(new PasswordBusyError());
  }
}
