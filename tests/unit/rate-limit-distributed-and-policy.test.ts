import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSuperAdminMfaPolicy, isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
import {
  closeRateLimitRedisClients,
  consumeCriticalRateLimit,
  getRedisUrl,
  parseRedisOptionsForTest,
} from "@/lib/security/rate-limit-distributed";

afterEach(async () => {
  await closeRateLimitRedisClients();
  vi.unstubAllEnvs();
});

describe("SUPER_ADMIN / OWNER MFA rollout policy", () => {
  it("defaults to warn mode in non-production without deadline", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", undefined);
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", undefined);
    expect(getSuperAdminMfaPolicy(new Date("2026-12-16T00:00:00Z"))).toEqual({
      mode: "warn",
      deadline: null,
      required: false,
    });
  });

  it("defaults to required mode in production and fails closed on malformed deadline", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", undefined);
    expect(getSuperAdminMfaPolicy().required).toBe(true);
    expect(getSuperAdminMfaPolicy().mode).toBe("required");

    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "warn");
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", "not-a-date");
    expect(getSuperAdminMfaPolicy().required).toBe(true);
    expect(isMfaPrivilegedRole("SUPER_ADMIN")).toBe(true);
    expect(isMfaPrivilegedRole("OWNER")).toBe(true);
    expect(isMfaPrivilegedRole("CONTENT_MANAGER")).toBe(false);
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

describe("distributed rate limiter (ioredis)", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("parses redis:// and rediss:// URLs with TLS SNI, ACL, IPv6, and db", () => {
    const tlsHost = parseRedisOptionsForTest("rediss://svc:s%40cret@redis.example.com:6380/2");
    expect(tlsHost.host).toBe("redis.example.com");
    expect(tlsHost.port).toBe(6380);
    expect(tlsHost.username).toBe("svc");
    expect(tlsHost.password).toBe("s@cret");
    expect(tlsHost.db).toBe(2);
    expect(tlsHost.tls).toMatchObject({ servername: "redis.example.com", rejectUnauthorized: true });

    const tlsIp = parseRedisOptionsForTest("rediss://[::1]:6380/0");
    expect(tlsIp.host).toBe("::1");
    expect((tlsIp.tls as { servername?: string }).servername).toBeUndefined();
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
