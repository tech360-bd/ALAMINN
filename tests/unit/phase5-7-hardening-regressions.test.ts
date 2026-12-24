import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isLoopbackHostname,
  resolveBindHostname,
  verifyInternalServiceRequest,
} from "../../mini-services/_shared/bun-shim";
import { parseRedisOptions } from "@/lib/security/rate-limit-distributed";
import { getSuperAdminMfaPolicy } from "@/lib/auth/mfa-policy";
import {
  assertResumable,
  canTransitionTask,
  planResumption,
} from "@/lib/grid/lifecycle";

const ROOT = resolve(__dirname, "../..");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Loopback validation and internal HMAC replay protection", () => {
  it("accepts genuine loopback addresses and rejects spoofed 127.* hostnames", () => {
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("127.0.1.5")).toBe(true);
    expect(isLoopbackHostname("::1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("localhost")).toBe(true);

    expect(isLoopbackHostname("127.evil.com")).toBe(false);
    expect(isLoopbackHostname("127.0.0.999")).toBe(false);
    expect(isLoopbackHostname("0.0.0.0")).toBe(false);
    expect(() => resolveBindHostname("127.evil.com")).toThrow(/non-loopback/i);
  });

  it("rejects replayed internal HMAC signatures within the timestamp window", () => {
    const secret = "internal-hmac-test-secret-32-bytes-minimum!";
    vi.stubEnv("INTERNAL_SERVICE_SECRET", secret);
    const ts = String(Date.now());
    const pathname = "/process";
    const sig = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${ts}:POST:${pathname}`)
      .digest("hex");

    const makeReq = () =>
      new Request(`http://127.0.0.1:3007${pathname}`, {
        method: "POST",
        headers: {
          "x-internal-timestamp": ts,
          "x-internal-signature": sig,
        },
      });

    expect(verifyInternalServiceRequest(makeReq())).toEqual({ ok: true });
    const replay = verifyInternalServiceRequest(makeReq());
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.status).toBe(401);
  });
});

describe("Redis distributed rate-limit URL parsing (IPv6, TLS, ACL, DB)", () => {
  it("parses IPv6 hosts, DB index, ACL credentials, and RFC 6066 TLS SNI correctly", () => {
    const v6 = parseRedisOptions("redis://alice:s%24ecret@[::1]:6379/2");
    expect(v6.host).toBe("::1");
    expect(v6.family).toBe(6);
    expect(v6.db).toBe(2);
    expect(v6.username).toBe("alice");
    expect(v6.password).toBe("s$ecret");
    expect(v6.tls).toBeUndefined();

    const tlsHost = parseRedisOptions("rediss://cache.alaminn.internal:6380/1");
    expect(tlsHost.tls).toEqual({ rejectUnauthorized: true, servername: "cache.alaminn.internal" });

    // RFC 6066: IP literal must NOT be passed as TLS SNI servername.
    const tlsIp = parseRedisOptions("rediss://[2001:db8::1]:6380/0");
    expect(tlsIp.tls).toEqual({ rejectUnauthorized: true });
    expect(tlsIp.family).toBe(6);
  });
});

describe("MFA policy defaults and deadline fail-closed behavior", () => {
  it("defaults to required in production and fails closed on malformed deadline", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "");
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", "");
    expect(getSuperAdminMfaPolicy().required).toBe(true);

    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "warn");
    const warnPolicy = getSuperAdminMfaPolicy();
    expect(warnPolicy.required).toBe(false);
    expect(warnPolicy.explicitWarnOverride).toBe(true);

    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", "not-a-date");
    expect(getSuperAdminMfaPolicy().required).toBe(true);
  });

  it("enforces required once deadline has passed in non-production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SUPER_ADMIN_MFA_ENFORCEMENT", "warn");
    vi.stubEnv("SUPER_ADMIN_MFA_REQUIRED_AFTER", "2026-01-01T00:00:00Z");
    expect(getSuperAdminMfaPolicy(new Date("2026-06-01T00:00:00Z")).required).toBe(true);
    expect(getSuperAdminMfaPolicy(new Date("2025-12-01T00:00:00Z")).required).toBe(false);
  });
});

describe("Intelligence Grid lifecycle and resumption safety", () => {
  it("prevents skipping VALIDATING and pauses interrupted irreversible steps", () => {
    expect(canTransitionTask("RUNNING", "COMPLETED").ok).toBe(false);
    expect(canTransitionTask("RUNNING", "VALIDATING").ok).toBe(true);
    expect(canTransitionTask("VALIDATING", "COMPLETED").ok).toBe(true);
    expect(assertResumable("COMPLETED").ok).toBe(false);

    const plan = planResumption([
      { stepKey: "s1", kind: "irreversible", status: "SUCCEEDED" },
      { stepKey: "s2", kind: "irreversible", status: "RUNNING" },
      { stepKey: "s3", kind: "reversible", status: "RUNNING" },
      { stepKey: "s4", kind: "reversible", status: "PENDING" },
    ]);
    expect(plan.skipped).toEqual(["s1"]);
    expect(plan.needsReview).toEqual(["s2"]);
    expect(plan.toRun).toEqual(["s3", "s4"]);
  });
});

describe("Docker provider preservation, binary forwarding, overlap guards, and docs", () => {
  it("preserves TARGET_PROVIDER across the ephemeral SQLite build inside Dockerfile", () => {
    const df = readFileSync(resolve(ROOT, "Dockerfile"), "utf8");
    expect(df).toContain('TARGET_PROVIDER="${DATABASE_PROVIDER}"');
    expect(df).toContain('if [ "${TARGET_PROVIDER}" = "mysql" ]');
    expect(df).not.toMatch(/export\s+[^;]*?DATABASE_PROVIDER="sqlite"/);
  });

  it("preserves binary payloads in UMC proxy & messaging-channel and allows spawning under VITEST", () => {
    const umcProxy = readFileSync(resolve(ROOT, "src/app/api/umc/[...path]/route.ts"), "utf8");
    expect(umcProxy).toContain("body: isSafe || !body ? undefined : body");
    expect(umcProxy).not.toContain('body?.toString("utf8")');

    const mc = readFileSync(resolve(ROOT, "mini-services/messaging-channel/index.ts"), "utf8");
    expect(mc).toContain("new Uint8Array(Buffer.concat(chunks))");
    expect(mc).toContain("result.arrayBuffer()");
    expect(mc).not.toContain("process.env.VITEST");
  });

  it("includes overlap guards in email-worker and health-monitor and avoids duplicate test:security", () => {
    expect(readFileSync(resolve(ROOT, "mini-services/email-worker/index.ts"), "utf8")).toContain("tickInFlight");
    expect(readFileSync(resolve(ROOT, "mini-services/health-monitor/index.ts"), "utf8")).toContain("checkInFlight");
    expect(readFileSync(resolve(ROOT, "mini-services/health-monitor/index.ts"), "utf8")).toContain('"3056"');
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["security:test"]).toBeDefined();
    expect(pkg.scripts["test:security"]).toBeUndefined();
    expect(existsSync(resolve(ROOT, "docs/PRODUCTION-DEPLOYMENT-GUIDE.md"))).toBe(true);
  });
});
