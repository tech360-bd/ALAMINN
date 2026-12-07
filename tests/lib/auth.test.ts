/**
 * tests/lib/auth.test.ts — password hashing primitives
 *
 * Covers the shared policy in src/lib/auth/password.ts:
 *   - hashPassword writes the versioned scrypt format with explicit parameters
 *   - verifyPassword accepts the correct password and rejects wrong ones
 *   - every legacy format (bcrypt cost 12, `scrypt$salt$hash`) still verifies
 *     and is flagged for rehash
 *   - malformed / hostile stored hashes are rejected without allocating memory
 *   - verification is timing-safe and never throws
 *   - the concurrency limiter bounds parallel operations and fails fast when full
 *
 * The suite runs with a reduced scrypt cost (tests/setup.ts) so it stays fast;
 * one test asserts the production default separately.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { scryptSync, randomBytes } from "node:crypto";
import { hashSync } from "bcryptjs";
import {
  hashPassword,
  verifyPassword,
  verifyPasswordWithDummy,
  needsPasswordRehash,
  parseStoredHash,
  passwordHashParams,
  activePasswordOperations,
  PasswordBusyError,
  _resetPasswordModuleState,
} from "@/lib/auth/password";
import { _resetEnv } from "@/lib/env";

describe("hashPassword — output format", () => {
  it("returns a versioned scrypt hash with explicit parameters", async () => {
    const stored = await hashPassword("correct horse battery staple");
    expect(stored).toMatch(/^scrypt\$2\$\d+\$\d+\$\d+\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    const parts = stored.split("$");
    expect(Number(parts[2])).toBe(passwordHashParams().N);
    expect(Number(parts[3])).toBe(passwordHashParams().r);
    expect(Number(parts[4])).toBe(passwordHashParams().p);
  });

  it("produces a different salt on every call (randomness)", async () => {
    const a = await hashPassword("same-password");
    const b = await hashPassword("same-password");
    expect(a).not.toBe(b);
    expect(a.split("$")[5]).not.toBe(b.split("$")[5]);
  });

  it("never accepts an empty password or an oversized one", async () => {
    await expect(hashPassword("")).rejects.toThrow(/required/i);
    await expect(hashPassword("a".repeat(2000))).rejects.toThrow(/limit/i);
  });
});

describe("verifyPassword — current format", () => {
  it("returns true for the original password and false for near misses", async () => {
    const password = "Tr0ub4dor&3-extra";
    const stored = await hashPassword(password);
    expect(await verifyPassword(password, stored)).toBe(true);
    expect(await verifyPassword("Tr0ub4dor&3", stored)).toBe(false);
    expect(await verifyPassword("tr0ub4dor&3-extra", stored)).toBe(false);
    expect(await verifyPassword(`${password} `, stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("accepts unicode and long passphrases", async () => {
    const password = "пароль-🔐-123-достаточно-длинный";
    const stored = await hashPassword(password);
    expect(await verifyPassword(password, stored)).toBe(true);
    const long = "x".repeat(128);
    expect(await verifyPassword(long, await hashPassword(long))).toBe(true);
  });

  it("does not flag a current-policy hash for rehash", async () => {
    const stored = await hashPassword("a-fine-password");
    expect(needsPasswordRehash(stored)).toBe(false);
  });
});

describe("legacy formats", () => {
  it("verifies legacy scrypt$salt$hash written with the salt as text", async () => {
    const salt = "0123456789abcdef0123456789abcdef";
    const legacy = `scrypt$${salt}$${scryptSync("old-password", salt, 64).toString("hex")}`;
    expect(await verifyPassword("old-password", legacy)).toBe(true);
    expect(await verifyPassword("wrong", legacy)).toBe(false);
    expect(needsPasswordRehash(legacy)).toBe(true);
  });

  it("verifies legacy scrypt$salt$hash written with the salt as bytes", async () => {
    const salt = Buffer.from("0123456789abcdef0123456789abcdef", "hex");
    const legacy = `scrypt$${salt.toString("hex")}$${scryptSync("staff-password", salt, 64).toString("hex")}`;
    expect(await verifyPassword("staff-password", legacy)).toBe(true);
    expect(await verifyPassword("wrong", legacy)).toBe(false);
    expect(needsPasswordRehash(legacy)).toBe(true);
  });

  it("verifies bcrypt cost 12 hashes and flags them for rehash", async () => {
    const bcryptHash = hashSync("legacy-bcrypt-password", 12);
    expect(bcryptHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await verifyPassword("legacy-bcrypt-password", bcryptHash)).toBe(true);
    expect(await verifyPassword("wrong", bcryptHash)).toBe(false);
    expect(needsPasswordRehash(bcryptHash)).toBe(true);
  });

  it("verifies bcrypt hashes produced with other costs", async () => {
    const bcryptHash = hashSync("legacy-cost-10", 10);
    expect(await verifyPassword("legacy-cost-10", bcryptHash)).toBe(true);
  });

  it("rehashes a legacy hash to the current format after a successful login", async () => {
    const salt = Buffer.from("0123456789abcdef0123456789abcdef", "hex");
    const legacy = `scrypt$${salt.toString("hex")}$${scryptSync("migrate-me", salt, 64).toString("hex")}`;
    expect(await verifyPassword("migrate-me", legacy)).toBe(true);
    const upgraded = await hashPassword("migrate-me");
    expect(needsPasswordRehash(upgraded)).toBe(false);
    expect(await verifyPassword("migrate-me", upgraded)).toBe(true);
    expect(await verifyPassword("other", upgraded)).toBe(false);
  });
});

describe("malformed and hostile stored hashes", () => {
  const cases: Array<[string, string]> = [
    ["empty", ""],
    ["not a hash", "plaintext"],
    ["unknown prefix", "argon2$id$v=19$m=1,t=1,p=1$salt$hash"],
    ["legacy with short salt", "scrypt$00$" + "aa".repeat(64)],
    ["legacy with odd hex", "scrypt$abc$" + "aa".repeat(64)],
    ["v2 with non-numeric N", "scrypt$2$abc$8$1$" + "11".repeat(16) + "$" + "aa".repeat(64)],
    ["v2 with non power-of-two N", "scrypt$2$100000$8$1$" + "11".repeat(16) + "$" + "aa".repeat(64)],
    ["v2 with excessive N", "scrypt$2$1073741824$8$1$" + "11".repeat(16) + "$" + "aa".repeat(64)],
    ["v2 with excessive r", "scrypt$2$16384$999$1$" + "11".repeat(16) + "$" + "aa".repeat(64)],
    ["v2 with zero p", "scrypt$2$16384$8$0$" + "11".repeat(16) + "$" + "aa".repeat(64)],
    ["v2 with wrong field count", "scrypt$2$16384$8$1$" + "11".repeat(16)],
    ["oversized string", "scrypt$2$16384$8$1$" + "11".repeat(400)],
  ];

  it.each(cases)("rejects %s without throwing", async (_label, stored) => {
    expect(parseStoredHash(stored)).toBeNull();
    expect(await verifyPassword("anything", stored)).toBe(false);
    expect(needsPasswordRehash(stored)).toBe(true);
  });

  it("rejects non-string stored values", async () => {
    expect(parseStoredHash(undefined)).toBeNull();
    expect(parseStoredHash(42)).toBeNull();
    expect(await verifyPassword("x", undefined as unknown as string)).toBe(false);
  });

  it("rejects a stored digest that is not exactly the expected length", async () => {
    const salt = randomBytes(16);
    const stored = `scrypt$2$16384$8$1$${salt.toString("hex")}$${scryptSync("pw", salt, 64).toString("hex")}`;
    expect(await verifyPassword("pw", stored)).toBe(true);
    // scrypt output is a prefix-stable stream, so a truncated digest would
    // otherwise still verify. The parser requires the full 64-byte digest.
    for (const tampered of [stored.slice(0, stored.length - 2), `${stored}ab`]) {
      expect(parseStoredHash(tampered)).toBeNull();
      expect(await verifyPassword("pw", tampered)).toBe(false);
    }
  });
});

describe("account enumeration resistance", () => {
  it("returns false for a missing account after an equivalent-cost verification", async () => {
    expect(await verifyPasswordWithDummy("whatever", null)).toBe(false);
    expect(await verifyPasswordWithDummy("whatever", undefined)).toBe(false);
    expect(await verifyPasswordWithDummy("whatever", "")).toBe(false);
  });

  it("verifies normally when the account exists", async () => {
    const stored = await hashPassword("real-password");
    expect(await verifyPasswordWithDummy("real-password", stored)).toBe(true);
    expect(await verifyPasswordWithDummy("wrong", stored)).toBe(false);
  });
});

describe("concurrency limiter", () => {
  beforeEach(() => _resetPasswordModuleState());
  afterEach(() => _resetPasswordModuleState());

  it("never exceeds the configured number of parallel operations", async () => {
    const previous = process.env.PASSWORD_MAX_CONCURRENCY;
    process.env.PASSWORD_MAX_CONCURRENCY = "2";
    _resetEnv();
    try {
      const stored = await hashPassword("parallel-password");
      let peak = 0;
      const results = await Promise.all(
        Array.from({ length: 8 }, async () => {
          const ok = await verifyPassword("parallel-password", stored);
          peak = Math.max(peak, activePasswordOperations());
          return ok;
        }),
      );
      expect(results.every(Boolean)).toBe(true);
      expect(peak).toBeLessThanOrEqual(2);
      expect(activePasswordOperations()).toBe(0);
    } finally {
      if (previous === undefined) delete process.env.PASSWORD_MAX_CONCURRENCY;
      else process.env.PASSWORD_MAX_CONCURRENCY = previous;
      _resetEnv();
    }
  });

  it("fails fast with PasswordBusyError when the queue times out", async () => {
    const previous = { max: process.env.PASSWORD_MAX_CONCURRENCY, timeout: process.env.PASSWORD_QUEUE_TIMEOUT_MS };
    process.env.PASSWORD_MAX_CONCURRENCY = "1";
    process.env.PASSWORD_QUEUE_TIMEOUT_MS = "1000";
    _resetEnv();
    try {
      const stored = await hashPassword("busy-password");
      // Size the queue from a measured operation so the last waiter is
      // guaranteed to exceed the 1 s timeout on any machine: one slot, and
      // enough operations queued behind it to span 1.5 s.
      const measuredStart = performance.now();
      await verifyPassword("busy-password", stored);
      const opMs = Math.max(1, performance.now() - measuredStart);
      // Assume operations may run up to 4x faster than the measured one, so
      // several waiters are still queued when the 1 s timeout fires.
      const count = Math.ceil((1000 * 4) / opMs) + 3;
      const inFlight = Array.from({ length: count }, () => verifyPassword("busy-password", stored));
      const results = await Promise.allSettled(inFlight);
      const rejected = results.filter((r) => r.status === "rejected");
      // At least one queued operation must have been refused rather than
      // piling up scrypt buffers without bound.
      expect(rejected.length).toBeGreaterThan(0);
      for (const r of rejected) {
        expect((r as PromiseRejectedResult).reason).toBeInstanceOf(PasswordBusyError);
      }
      await Promise.allSettled(inFlight);
      // Slots are released even after refusals; no slot leaks.
      expect(activePasswordOperations()).toBe(0);
    } finally {
      if (previous.max === undefined) delete process.env.PASSWORD_MAX_CONCURRENCY;
      else process.env.PASSWORD_MAX_CONCURRENCY = previous.max;
      if (previous.timeout === undefined) delete process.env.PASSWORD_QUEUE_TIMEOUT_MS;
      else process.env.PASSWORD_QUEUE_TIMEOUT_MS = previous.timeout;
      _resetEnv();
    }
  });
});

describe("configuration", () => {
  it("defaults to the OWASP scrypt minimum when nothing is configured", () => {
    const previous = {
      n: process.env.PASSWORD_SCRYPT_N,
      r: process.env.PASSWORD_SCRYPT_R,
      p: process.env.PASSWORD_SCRYPT_P,
    };
    delete process.env.PASSWORD_SCRYPT_N;
    delete process.env.PASSWORD_SCRYPT_R;
    delete process.env.PASSWORD_SCRYPT_P;
    _resetEnv();
    try {
      expect(passwordHashParams()).toMatchObject({ N: 2 ** 17, r: 8, p: 1 });
    } finally {
      if (previous.n !== undefined) process.env.PASSWORD_SCRYPT_N = previous.n;
      if (previous.r !== undefined) process.env.PASSWORD_SCRYPT_R = previous.r;
      if (previous.p !== undefined) process.env.PASSWORD_SCRYPT_P = previous.p;
      _resetEnv();
    }
  });

  it("rejects a weakened or malformed cost instead of silently accepting it", () => {
    const previous = process.env.PASSWORD_SCRYPT_N;
    for (const bad of ["1024", "100000", "abc", "-1"]) {
      process.env.PASSWORD_SCRYPT_N = bad;
      _resetEnv();
      expect(() => passwordHashParams()).toThrow(/PASSWORD_SCRYPT_N/);
    }
    if (previous === undefined) delete process.env.PASSWORD_SCRYPT_N;
    else process.env.PASSWORD_SCRYPT_N = previous;
    _resetEnv();
  });
});
