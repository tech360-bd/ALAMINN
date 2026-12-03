import { describe, expect, it, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import {
  SCRYPT_PARAMS,
  hashInternalCredential,
  isBrowserOriginatedRequest,
  isLoopbackHostname,
  resolveBindHostname,
  verifyInternalCredential,
  verifyInternalServiceRequest,
} from "../../mini-services/_shared/bun-shim";
import {
  MAX_RAW_EMAIL_INPUT_LENGTH,
  validateBoundedEmailAddress,
  validateHeaderSafeSubject,
} from "../../mini-services/email-worker/index";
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

    // Pre-hashed scrypt credential configured in INTERNAL_SERVICE_SECRET
    const preHashed = hashInternalCredential(signingKey);
    vi.stubEnv("INTERNAL_SERVICE_SECRET", preHashed);
    const hashedBearerReq = new Request("http://127.0.0.1:3005/send", {
      method: "POST",
      headers: { authorization: `Bearer ${signingKey}` },
    });
    expect(verifyInternalServiceRequest(hashedBearerReq)).toEqual({ ok: true });

    const wrongKeyReq = new Request("http://127.0.0.1:3005/send", {
      method: "POST",
      headers: { authorization: "Bearer wrong-internal-service-key-at-least-32-bytes" },
    });
    expect(verifyInternalServiceRequest(wrongKeyReq)).toMatchObject({ ok: false, status: 401 });
  });

  it("hashes and verifies internal credentials with scryptSync + timingSafeEqual, rejecting wrong keys and malformed hashes", () => {
    expect(SCRYPT_PARAMS.N).toBeGreaterThanOrEqual(16_384);
    expect(SCRYPT_PARAMS.r).toBe(8);
    expect(SCRYPT_PARAMS.p).toBe(1);
    expect(SCRYPT_PARAMS.keyLen).toBe(32);

    const validKey = "production-internal-credential-32-bytes-minimum!!";
    const encodedA = hashInternalCredential(validKey);
    const encodedB = hashInternalCredential(validKey);
    expect(encodedA).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    // Unique CSPRNG salt per hash invocation
    expect(encodedA).not.toBe(encodedB);

    // Correct credentials verify against both scrypt hash and raw key
    expect(verifyInternalCredential(validKey, encodedA)).toBe(true);
    expect(verifyInternalCredential(validKey, encodedB)).toBe(true);
    expect(verifyInternalCredential(validKey, validKey)).toBe(true);

    // Incorrect credentials fail (same length, shorter, longer)
    expect(verifyInternalCredential("production-internal-credential-32-bytes-minimum??", encodedA)).toBe(false);
    expect(verifyInternalCredential("short-wrong-key-16b", encodedA)).toBe(false);
    expect(verifyInternalCredential(`${validKey}-extra-suffix`, encodedA)).toBe(false);
    expect(verifyInternalCredential("short-wrong-key-16b", validKey)).toBe(false);

    // Malformed / downgraded hashes fail closed without throwing
    expect(() => hashInternalCredential("too-short")).toThrow(/between 16 and 1024/);
    expect(verifyInternalCredential(validKey, "scrypt$malformed")).toBe(false);
    expect(verifyInternalCredential(validKey, "scrypt$1024$8$1$" + "aa".repeat(16) + "$" + "bb".repeat(32))).toBe(false);
    expect(verifyInternalCredential(validKey, "scrypt$20000$8$1$" + "aa".repeat(16) + "$" + "bb".repeat(32))).toBe(false);
    expect(verifyInternalCredential(validKey, "scrypt$16384$8$1$not_hex_at_all_1234567890123456$" + "bb".repeat(32))).toBe(false);
    expect(verifyInternalCredential(validKey, "scrypt$16384$8$1$" + "aa".repeat(16) + "$short")).toBe(false);
    expect(verifyInternalCredential(validKey, "sha256$deadbeef$" + "bb".repeat(32))).toBe(false);
    expect(verifyInternalCredential("", encodedA)).toBe(false);
    expect(verifyInternalCredential("x".repeat(2048), encodedA)).toBe(false);
  });

  it("validates email-worker inputs in bounded linear time without regex backtracking on both /queue and /send paths", () => {
    // Valid email addresses
    expect(validateBoundedEmailAddress("student.applicant+2026@sub.university.edu")).toEqual({
      valid: true,
      email: "student.applicant+2026@sub.university.edu",
    });
    expect(validateBoundedEmailAddress("  ops@alaminn-example.org  ")).toEqual({
      valid: true,
      email: "ops@alaminn-example.org",
    });

    // Invalid structures & header injection attempts
    expect(validateBoundedEmailAddress("")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("plainaddress")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("@domain.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress(".leading@domain.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("trailing.@domain.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("double..dot@domain.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("two@at@domain.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("user@-badlabel.com")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("user@singlelabel")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("user@domain.123")).toMatchObject({ valid: false });
    expect(validateBoundedEmailAddress("victim@example.com\r\nBcc: attacker@evil.org")).toMatchObject({
      valid: false,
    });
    expect(validateHeaderSafeSubject("Reset link\r\nBcc: leak@evil.org")).toMatchObject({
      valid: false,
      reason: "header_injection_char",
    });

    // Pathological CodeQL ReDoS vector ('!@!.' + '!.'.repeat(100_000)) and 1 MB input.
    // The property under test is "the length guard rejects before any character
    // scan", so it is asserted by counting character reads rather than by a
    // wall-clock bound, which would measure runner contention instead.
    const redosPayload = "!@!." + "!.".repeat(100_000);
    const megabytePayload = "a".repeat(1_000_000) + "@example.com";
    expect(redosPayload.length).toBeGreaterThan(MAX_RAW_EMAIL_INPUT_LENGTH);

    const charCodeAtSpy = vi.spyOn(String.prototype, "charCodeAt");
    try {
      for (let i = 0; i < 100; i++) {
        expect(validateBoundedEmailAddress(redosPayload)).toEqual({
          valid: false,
          reason: "exceeds_max_length",
        });
        expect(validateBoundedEmailAddress(megabytePayload)).toEqual({
          valid: false,
          reason: "exceeds_max_length",
        });
      }
    } finally {
      const scannedCharacters = charCodeAtSpy.mock.calls.length;
      charCodeAtSpy.mockRestore();
      // 200 oversized inputs, zero per-character work: the guard is O(1).
      expect(scannedCharacters).toBe(0);
    }

    // A legitimate address still performs a bounded scan (at most one read per
    // character of the trimmed address).
    const validAddress = "student.applicant+2026@sub.university.edu";
    const validSpy = vi.spyOn(String.prototype, "charCodeAt");
    try {
      expect(validateBoundedEmailAddress(validAddress)).toEqual({
        valid: true,
        email: validAddress,
      });
    } finally {
      const reads = validSpy.mock.calls.length;
      validSpy.mockRestore();
      expect(reads).toBeLessThanOrEqual(validAddress.length * 4);
    }

    // Ensure mini-services/email-worker/index.ts contains zero RegExp literals or constructors
    const emailWorkerSource = readFileSync(
      resolve(process.cwd(), "mini-services/email-worker/index.ts"),
      "utf8",
    );
    expect(emailWorkerSource).not.toContain("new RegExp");
    expect(emailWorkerSource).not.toContain("[^\\s@]+@");
    expect(emailWorkerSource).not.toMatch(/\.match\s*\(/);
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
