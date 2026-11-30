import { describe, expect, it, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import {
  isBrowserOriginatedRequest,
  isLoopbackHostname,
  resolveBindHostname,
  verifyInternalServiceRequest,
} from "../../mini-services/_shared/bun-shim";
import {
  assertSafeOutboundUrl,
  assertSafeOutboundUrlSync,
  isPublicIpAddress,
  isDisallowedHostname,
} from "@/lib/security/ssrf";
import {
  encryptToken,
  decryptToken,
  isEncryptedTokenPayload,
} from "@/lib/social/crypto";
import { csvCell, neutralizeCsvFormula, toCsv } from "@/lib/csv";
import { looksLikePlainText, validateFileSignature } from "@/lib/upload-validation";
import { verifyCronAuth } from "@/lib/cron-auth";
import { config as proxyConfig } from "@/proxy";
import { resolveDatabaseUrl } from "@/lib/database-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Finding 1 — Internal mini-services loopback, CORS/browser block, & HMAC auth", () => {
  it("defaults to 127.0.0.1 and refuses non-loopback bind without MINI_SERVICE_ALLOW_EXTERNAL", () => {
    vi.stubEnv("MINI_SERVICE_BIND_HOST", "");
    vi.stubEnv("MINI_SERVICE_ALLOW_EXTERNAL", "");
    expect(resolveBindHostname()).toBe("127.0.0.1");
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("::1")).toBe(true);
    expect(() => resolveBindHostname("0.0.0.0")).toThrow(/non-loopback/);
  });

  it("rejects browser-originated requests and unauthenticated callers, accepting valid key or HMAC", () => {
    const signingKey = "internal-service-key-with-at-least-32-bytes-long";
    vi.stubEnv("INTERNAL_SERVICE_SECRET", signingKey);

    const browserReq = new Request("http://127.0.0.1:3005/send", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(isBrowserOriginatedRequest(browserReq)).toBe(true);
    expect(verifyInternalServiceRequest(browserReq)).toMatchObject({ ok: false, status: 403 });

    const anonymousReq = new Request("http://127.0.0.1:3005/send", { method: "POST" });
    expect(verifyInternalServiceRequest(anonymousReq)).toMatchObject({ ok: false, status: 401 });

    const directCallerReq = new Request("http://127.0.0.1:3005/send", {
      method: "POST",
      headers: { "x-internal-service-secret": signingKey },
    });
    expect(verifyInternalServiceRequest(directCallerReq)).toEqual({ ok: true });

    const tsMs = String(Date.now());
    const sig = createHmac("sha256", signingKey).update(`${tsMs}:POST:/send`).digest("hex");
    const hmacReq = new Request("http://127.0.0.1:3005/send", {
      method: "POST",
      headers: {
        "x-internal-timestamp": tsMs,
        "x-internal-signature": sig,
      },
    });
    expect(verifyInternalServiceRequest(hmacReq)).toEqual({ ok: true });
  });
});

describe("Finding 4 — Database provider alignment & fail-closed production resolution", () => {
  it("enforces DATABASE_PROVIDER match against DATABASE_URL", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_PROVIDER", "mysql");
    expect(() => resolveDatabaseUrl("file:/var/lib/alaminn/prod.db")).toThrow(/DATABASE_PROVIDER=mysql/);
    expect(resolveDatabaseUrl("mysql://app:pass@127.0.0.1:3306/alaminn")).toContain("mysql://");

    vi.stubEnv("DATABASE_PROVIDER", "sqlite");
    expect(() => resolveDatabaseUrl("mysql://app:pass@127.0.0.1:3306/alaminn")).toThrow(/DATABASE_PROVIDER=sqlite/);
    expect(resolveDatabaseUrl("file:/var/lib/alaminn/prod.db")).toBe("file:/var/lib/alaminn/prod.db");
  });
});

describe("Finding 5 — SSRF IPv4/IPv6/CGNAT/IMDS & HTTPS connector validation", () => {
  it("blocks loopback, RFC1918, CGNAT, cloud IMDS, IPv4-mapped IPv6, and non-HTTPS when required", async () => {
    expect(isPublicIpAddress("127.0.0.1")).toBe(false);
    expect(isPublicIpAddress("169.254.169.254")).toBe(false);
    expect(isPublicIpAddress("100.64.1.25")).toBe(false);
    expect(isPublicIpAddress("::1")).toBe(false);
    expect(isPublicIpAddress("::ffff:127.0.0.1")).toBe(false);
    expect(isPublicIpAddress("::ffff:169.254.169.254")).toBe(false);
    expect(isPublicIpAddress("fd00::1")).toBe(false);
    expect(isPublicIpAddress("93.184.216.34")).toBe(true);
    expect(isDisallowedHostname("metadata.google.internal")).toBe(true);

    expect(() => assertSafeOutboundUrlSync("http://169.254.169.254/latest/meta-data/", { requireHttps: false })).toThrow();
    expect(() => assertSafeOutboundUrlSync("https://[::1]:8080/internal")).toThrow();
    expect(() => assertSafeOutboundUrlSync("http://93.184.216.34/webhook", { requireHttps: true })).toThrow(/HTTPS/i);
    await expect(
      assertSafeOutboundUrl("https://93.184.216.34/webhook", { requireHttps: true, resolveDns: false }),
    ).resolves.toBeDefined();
  });
});

describe("Finding 8 — Dedicated INTEGRATION_ENCRYPTION_KEY versioned envelopes", () => {
  it("encrypts with v2: envelope under INTEGRATION_ENCRYPTION_KEY and isolates from JWT_SECRET", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "a".repeat(64));
    vi.stubEnv("JWT_SECRET", "b".repeat(64));
    const ct = encryptToken("xoxb-super-secret-token");
    expect(ct.startsWith("v2:")).toBe(true);
    expect(isEncryptedTokenPayload(ct)).toBe(true);
    expect(ct).not.toContain("xoxb-super-secret-token");
    expect(decryptToken(ct)).toBe("xoxb-super-secret-token");

    // Rotating JWT_SECRET does NOT break v2 integration secrets!
    vi.stubEnv("JWT_SECRET", "c".repeat(64));
    expect(decryptToken(ct)).toBe("xoxb-super-secret-token");

    // Rejects identical INTEGRATION_ENCRYPTION_KEY === JWT_SECRET
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "c".repeat(64));
    expect(() => encryptToken("another-secret")).toThrow(/distinct/i);

    // Wrong INTEGRATION_ENCRYPTION_KEY fails closed (returns null, never plaintext)
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "d".repeat(64));
    expect(decryptToken(ct)).toBeNull();
  });
});

describe("Finding 9 — Canonical CSV formula-injection neutralization", () => {
  it("neutralizes =, +, -, @, tab, CR, and leading control/whitespace formula payloads", () => {
    expect(neutralizeCsvFormula("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(neutralizeCsvFormula("+SUM(1,1)")).toBe("'+SUM(1,1)");
    expect(neutralizeCsvFormula("-2+3")).toBe("'-2+3");
    expect(neutralizeCsvFormula("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(neutralizeCsvFormula("  =HYPERLINK(\"https://evil\")")).toBe("'  =HYPERLINK(\"https://evil\")");
    expect(neutralizeCsvFormula("\t=1+1")).toBe("'\t=1+1");
    expect(csvCell("Normal Name")).toBe("Normal Name");

    const csv = toCsv(
      [{ name: "=1+1", email: "user@example.com" }],
      [
        { header: "Name", key: "name" },
        { header: "Email", key: "email" },
      ],
    );
    expect(csv).toContain("'=1+1");
  });
});

describe("Finding 10 & 11 — Proxy matcher, upload validation, & header-only cron auth", () => {
  it("proxy matcher does not skip /api or /admin paths ending in static-looking extensions", () => {
    const pattern = new RegExp(`^${proxyConfig.matcher[0]}$`);
    expect(pattern.test("/admin/secret.png")).toBe(true);
    expect(pattern.test("/api/v1/admin/export.csv")).toBe(true);
    expect(pattern.test("/_next/static/chunk.js")).toBe(false);
    expect(pattern.test("/favicon.ico")).toBe(false);
  });

  it("upload validator rejects SVG/HTML/executable MIME types and accepts real PNG magic bytes", () => {
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(validateFileSignature("image/svg+xml", svgBuf).ok).toBe(false);
    expect(validateFileSignature("text/html", Buffer.from("<!DOCTYPE html><script>alert(1)</script>")).ok).toBe(false);
    expect(validateFileSignature("image/png", svgBuf).ok).toBe(false);
    expect(looksLikePlainText(Buffer.from("abc\0def"))).toBe(false);
    expect(looksLikePlainText(Buffer.from("Plain study notes without control chars."))).toBe(true);

    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    expect(validateFileSignature("image/png", validPng).ok).toBe(true);
  });

  it("cron auth rejects ?secret= query string and accepts only Bearer or x-cron-secret header", () => {
    const cronSecret = "cron-secret-with-at-least-32-characters-entropy";
    vi.stubEnv("CRON_SECRET", cronSecret);

    const queryOnly = new NextRequest(`http://localhost/api/cron/email-queue?secret=${cronSecret}`);
    expect(verifyCronAuth(queryOnly).ok).toBe(false);

    const headerAuth = new NextRequest("http://localhost/api/cron/email-queue", {
      headers: { "x-cron-secret": cronSecret },
    });
    expect(verifyCronAuth(headerAuth).ok).toBe(true);

    const bearerAuth = new NextRequest("http://localhost/api/cron/email-queue", {
      headers: { authorization: `Bearer ${cronSecret}` },
    });
    expect(verifyCronAuth(bearerAuth).ok).toBe(true);
  });
});
