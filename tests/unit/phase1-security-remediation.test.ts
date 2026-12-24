import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  passwordStamp,
} from "@/lib/auth/mfa";
import {
  createMfaChallengeToken,
  verifyMfaChallengeToken,
} from "@/lib/auth/mfa-challenge";
import { resolveStaffSecret } from "@/lib/auth/secret";
import { mapUserRoleToStaffRole } from "@/lib/auth/rbac";
import { createToken, verifyToken } from "@/lib/auth/jwt";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import {
  assertAuthorizedEditPath,
  assertAuthorizedRepoPath,
  dispatchIsolatedWorktreeProposal,
} from "@/lib/personal-intelligence/coding-sandbox";
import {
  buildContainerRunArgs,
  executeIsolatedWorktreeProposal,
  resolveContainerSandboxConfig,
} from "../../scripts/coding-sandbox-worker";
import { assertSafeConfiguredUrl, assertSafeOutboundUrl, pinnedHttpRequest } from "@/lib/security/ssrf";
import { assertGeneratedClientMatchesUrl } from "@/lib/prisma-adapter";
import { closeRateLimitRedisClients } from "@/lib/security/rate-limit-distributed";

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeRateLimitRedisClients();
});

describe("Phase 1.1 & 1.6 — MFA crypto, challenge binding, and secret isolation", () => {
  it("requires dedicated MFA_ENCRYPTION_KEY (>=32 bytes) in production for encryption", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "a".repeat(64));
    vi.stubEnv("MFA_ENCRYPTION_KEY", "");
    expect(() => encryptTotpSecret(generateTotpSecret())).toThrow(/MFA_ENCRYPTION_KEY/i);

    vi.stubEnv("MFA_ENCRYPTION_KEY", "short-key");
    expect(() => encryptTotpSecret(generateTotpSecret())).toThrow(/MFA_ENCRYPTION_KEY/i);

    vi.stubEnv("MFA_ENCRYPTION_KEY", "b".repeat(48));
    const secret = generateTotpSecret();
    const enc = encryptTotpSecret(secret);
    expect(enc.startsWith("v2:")).toBe(true);
    expect(decryptTotpSecret(enc)).toBe(secret);
  });

  it("rejects truncated AES-GCM auth tags and malformed IV lengths (never 4-byte tags)", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "c".repeat(48));
    const enc = encryptTotpSecret(generateTotpSecret());
    const parts = enc.split(":");
    // v2:<kid>:<ivHex>:<tagHex>:<ctHex>
    // v2:<kid>:<iv>:<tag>:<ct> (base64url: 12B IV = 16 chars, 16B tag = 22 chars)
    const shortTag = [parts[0], parts[1], parts[2], parts[3].slice(0, 6), parts[4]].join(":");
    expect(() => decryptTotpSecret(shortTag)).toThrow(/auth tag length|corrupt|invalid/i);

    const shortIv = [parts[0], parts[1], parts[2].slice(0, 8), parts[3], parts[4]].join(":");
    expect(() => decryptTotpSecret(shortIv)).toThrow(/iv length|corrupt|invalid/i);
  });

  it("binds MFA challenge token to pwdStamp, sv, and source", async () => {
    const { token } = await createMfaChallengeToken({
      userId: "u1",
      email: "owner@example.com",
      role: "OWNER",
      passwordHash: "hash-v1",
      sessionVersion: 3,
      source: "legacy_setting",
    });
    const parsed = await verifyMfaChallengeToken(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.pwdStamp).toBe(passwordStamp("hash-v1"));
    expect(parsed?.sessionVersion).toBe(3);
    expect(parsed?.source).toBe("legacy_setting");
    expect(parsed?.pwdStamp).not.toBe(passwordStamp("hash-v2"));
  });

  it("refuses JWT_SECRET/AUTH_SECRET fallback for resolveStaffSecret() in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "x".repeat(64));
    vi.stubEnv("AUTH_SECRET", "y".repeat(64));
    vi.stubEnv("SESSION_SECRET", "");
    expect(resolveStaffSecret()).toBeNull();

    vi.stubEnv("SESSION_SECRET", "too-short");
    expect(resolveStaffSecret()).toBeNull();

    vi.stubEnv("SESSION_SECRET", "z".repeat(48));
    expect(resolveStaffSecret()?.toString()).toBeTruthy();
    expect(Buffer.from(resolveStaffSecret()!).toString("utf8")).toBe("z".repeat(48));
  });

  it("centralizes UserRole -> StaffRole mapping consistently", () => {
    expect(mapUserRoleToStaffRole("OWNER")).toBe("ADMIN");
    expect(mapUserRoleToStaffRole("SUPER_ADMIN")).toBe("ADMIN");
    expect(mapUserRoleToStaffRole("CONTENT_MANAGER")).toBe("EDITOR");
    expect(mapUserRoleToStaffRole("AI_REVIEWER")).toBe("AGENT");
    expect(mapUserRoleToStaffRole("SECURITY_AUDITOR")).toBe("VIEWER");
    expect(mapUserRoleToStaffRole("UNKNOWN_ROLE")).toBeNull();
  });

  it("rejects JWTs carrying non-integer or negative session version (sv)", async () => {
    const valid = await createToken("u1", "OWNER", { email: "a@b.c", name: "A", sessionVersion: 2 });
    expect((await verifyToken(valid))?.sessionVersion).toBe(2);

    const neg = await createToken("u1", "OWNER", { email: "a@b.c", name: "A", sessionVersion: -1 });
    expect(await verifyToken(neg)).toBeNull();

    const frac = await createToken("u1", "OWNER", { email: "a@b.c", name: "A", sessionVersion: 1.5 });
    expect(await verifyToken(frac)).toBeNull();
  });
});

describe("Phase 1.2 — Least-privilege RBAC and coding sandbox isolation", () => {
  it("restricts security_settings.update and ai_tasks.delete strictly to OWNER/SUPER_ADMIN", () => {
    for (const role of ["OWNER", "SUPER_ADMIN"] as const) {
      expect(isPrivilegedRole(role)).toBe(true);
      expect(hasPermission(role, "security_settings.update")).toBe(true);
      expect(hasPermission(role, "ai_tasks.delete")).toBe(true);
    }
    for (const role of ["CONTENT_MANAGER", "PROJECT_MANAGER", "CRM_MANAGER", "MARKETING_MANAGER", "AI_REVIEWER", "SECURITY_AUDITOR", "VIEWER"] as const) {
      expect(isPrivilegedRole(role)).toBe(false);
      expect(hasPermission(role, "security_settings.update")).toBe(false);
      expect(hasPermission(role, "ai_tasks.delete")).toBe(false);
    }
    expect(hasPermission("SECURITY_AUDITOR", "audit_logs.export")).toBe(true);
    expect(hasPermission("AI_REVIEWER", "audit_logs.view")).toBe(true);
    expect(hasPermission("AI_REVIEWER", "audit_logs.export")).toBe(false);
  });

  it("blocks edits to package.json, tsconfig.json, and leading-dash paths", () => {
    expect(() => assertAuthorizedEditPath("package.json")).toThrow(/read-only/i);
    expect(() => assertAuthorizedEditPath("tsconfig.json")).toThrow(/read-only/i);
    expect(() => assertAuthorizedRepoPath("-f")).toThrow();
    expect(() => assertAuthorizedEditPath("--all")).toThrow();
  });

  it("disables host vitestTarget execution by default and builds hardened container flags", async () => {
    vi.stubEnv("CODING_SANDBOX_ENABLE_EXECUTION", "");
    expect(resolveContainerSandboxConfig()).toBeNull();
    await expect(
      dispatchIsolatedWorktreeProposal({
        edits: [{ path: "docs/test.md", newContent: "# hi\n" }],
        vitestTarget: "tests/unit/rate-limit-unified.test.ts",
      }),
    ).rejects.toMatchObject({ code: "SANDBOX_EXECUTION_DISABLED" });

    expect(() =>
      executeIsolatedWorktreeProposal({
        edits: [{ path: "docs/test.md", newContent: "# hi\n" }],
        vitestTarget: "tests/unit/rate-limit-unified.test.ts",
      }),
    ).toThrow(/container isolation is not available/i);

    const args = buildContainerRunArgs(
      { runtime: "docker", image: "node:22.22.3-bookworm-slim" },
      "/repo",
      "/tmp/wt-1",
      "tests/unit/x.test.ts",
    );
    for (const flag of [
      "--rm",
      "--network=none",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--user=65534:65534",
      "--pids-limit=128",
      "--memory=512m",
      "--cpus=1",
    ]) {
      expect(args).toContain(flag);
    }
  });
});

describe("Phase 1.3 — SSRF validation and pinnedHttpRequest", () => {
  it("handles allowLoopbackInDev for localhost only outside production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const ok = await assertSafeOutboundUrl("http://localhost:8080/health", {
      requireHttps: false,
      allowLoopbackInDev: true,
      customLookup: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(ok.pinnedAddress).toEqual({ address: "127.0.0.1", family: 4 });

    vi.stubEnv("NODE_ENV", "production");
    await expect(
      assertSafeOutboundUrl("http://localhost:8080/health", {
        requireHttps: false,
        allowLoopbackInDev: true,
        customLookup: async () => [{ address: "127.0.0.1", family: 4 }],
      }),
    ).rejects.toThrow();
  });

  it("allows an explicitly configured local daemon but never private LAN or metadata hosts", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(assertSafeConfiguredUrl("http://127.0.0.1:11434/v1", { allowLocalInProd: true }))
      .resolves.toBeInstanceOf(URL);
    // `localhost` is allowed only when every resolved address is loopback.
    await expect(assertSafeConfiguredUrl("http://localhost:11434/v1", { allowLocalInProd: true }))
      .resolves.toBeInstanceOf(URL);
    await expect(assertSafeConfiguredUrl("http://127.0.0.1:11434/v1")).rejects.toThrow(/HTTPS/);
    await expect(assertSafeConfiguredUrl("http://10.0.0.5:11434/v1", { allowLocalInProd: true }))
      .rejects.toThrow();
    await expect(assertSafeConfiguredUrl("https://169.254.169.254/latest/meta-data"))
      .rejects.toThrow();
    vi.stubEnv("NODE_ENV", "test");
    await expect(assertSafeConfiguredUrl("http://localhost:11434/v1")).resolves.toBeInstanceOf(URL);
    await expect(
      assertSafeOutboundUrl("http://localhost:11434/v1", {
        requireHttps: false,
        allowLocalService: true,
        customLookup: async () => [{ address: "127.0.0.1", family: 4 }],
      }),
    ).resolves.toMatchObject({ pinnedAddress: { address: "127.0.0.1", family: 4 } });
  });

  it("blocks DNS rebinding to IMDS and IPv4-mapped IPv6 loopback", async () => {
    await expect(
      assertSafeOutboundUrl("https://rebind.example.com/hook", {
        customLookup: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "169.254.169.254", family: 4 },
        ],
      }),
    ).rejects.toThrow(/public IP/i);

    await expect(
      assertSafeOutboundUrl("https://mapped.example.com/hook", {
        customLookup: async () => [{ address: "::ffff:127.0.0.1", family: 6 }],
      }),
    ).rejects.toThrow(/public IP/i);
  });

  it("rejects 3xx redirects and oversized bodies over a real loopback socket", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
      } else if (req.url === "/big") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("x".repeat(4096));
      } else {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const ok = await pinnedHttpRequest(`http://127.0.0.1:${port}/ok`, {
        requireHttps: false,
        allowLoopbackInDev: true,
        rejectRedirects: true,
      });
      expect(ok.status).toBe(200);
      expect(JSON.parse(ok.body.toString("utf8"))).toEqual({ ok: true });

      await expect(
        pinnedHttpRequest(`http://127.0.0.1:${port}/redirect`, {
          requireHttps: false,
          allowLoopbackInDev: true,
          rejectRedirects: true,
        }),
      ).rejects.toMatchObject({ code: "SSRF_REDIRECT_BLOCKED" });

      await expect(
        pinnedHttpRequest(`http://127.0.0.1:${port}/big`, {
          requireHttps: false,
          allowLoopbackInDev: true,
          maxResponseBytes: 128,
        }),
      ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("Phase 1.4 — Prisma generated client provider parity check", () => {
  it("matches generated SQLite client and rejects mismatched mysql:// URL", () => {
    expect(() => assertGeneratedClientMatchesUrl("file:/tmp/test.db")).not.toThrow();
    expect(() => assertGeneratedClientMatchesUrl("mysql://user:pass@127.0.0.1:3306/app")).toThrow(
      /Prisma client provider mismatch/i,
    );
  });
});
