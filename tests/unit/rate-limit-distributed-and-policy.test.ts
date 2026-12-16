import { afterEach, describe, expect, it, vi } from "vitest";
import { getSuperAdminMfaPolicy } from "@/lib/auth/mfa-policy";
import {
  consumeCriticalRateLimit,
  encodeRespForTest,
  getRedisUrl,
  parseRespForTest,
} from "@/lib/security/rate-limit-distributed";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SUPER_ADMIN MFA rollout policy", () => {
  it("defaults to warn mode without deadline", () => {
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", undefined);
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", undefined);
    expect(getSuperAdminMfaPolicy(new Date("2026-12-16T00:00:00Z"))).toEqual({
      mode: "warn",
      deadline: null,
      required: false,
    });
  });

  it("requires MFA when mode is required or deadline has passed", () => {
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "required");
    expect(getSuperAdminMfaPolicy().required).toBe(true);

    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "warn");
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", "2026-12-01T00:00:00.000Z");
    expect(getSuperAdminMfaPolicy(new Date("2026-11-30T23:59:59.000Z")).required).toBe(false);
    expect(getSuperAdminMfaPolicy(new Date("2026-12-01T00:00:00.000Z")).required).toBe(true);
  });
});

describe("distributed rate limiter", () => {
  it("encodes and parses RESP frames round-trip", () => {
    const encoded = encodeRespForTest(["INCR", "rl:test:1"]);
    expect(encoded).toBe("*2\r\n$4\r\nINCR\r\n$9\r\nrl:test:1\r\n");
    expect(parseRespForTest(Buffer.from(":42\r\n"))?.value).toBe(42);
    expect(parseRespForTest(Buffer.from("+OK\r\n"))?.value).toBe("OK");
    expect(parseRespForTest(Buffer.from("$-1\r\n"))?.value).toBeNull();
  });

  it("falls back to bounded in-memory limiter when REDIS_URL is unset", async () => {
    vi.stubEnv("REDIS_URL", undefined);
    vi.stubEnv("RATE_LIMIT_REDIS_URL", undefined);
    expect(getRedisUrl()).toBeNull();
    const res = await consumeCriticalRateLimit({
      key: `unit-mem-${Date.now()}`,
      limit: 2,
      windowMs: 10_000,
    });
    expect(res.allowed).toBe(true);
    expect(res.backend).toBe("memory");
  });

  it("fails closed when REDIS_URL is configured but unreachable", async () => {
    vi.stubEnv("RATE_LIMIT_REDIS_URL", "redis://127.0.0.1:1/0");
    vi.stubEnv("REDIS_URL", undefined);
    const res = await consumeCriticalRateLimit({
      key: "unit-fail-closed",
      limit: 5,
      windowMs: 10_000,
    });
    expect(res.allowed).toBe(false);
    expect(res.backend).toBe("redis");
    expect(res.degraded).toBe(true);
  });
});
