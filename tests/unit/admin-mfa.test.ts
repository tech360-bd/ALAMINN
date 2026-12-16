import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCodes,
  parseRecoveryCodeHashes,
  serializeRecoveryCodeHashes,
  verifyAndConsumeRecoveryCode,
  verifyTotp,
  verifyTotpDetailed,
  totp,
} from "@/lib/auth/mfa";
import { base32Decode, base32Encode } from "@/lib/auth/mfa";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("admin MFA (TOTP + recovery codes)", () => {
  it("generates a base32 secret and round-trips through base32", () => {
    const secret = generateMfaSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(secret.length).toBeGreaterThanOrEqual(16);
    const decoded = base32Decode(secret);
    expect(decoded.length).toBeGreaterThanOrEqual(10);
    expect(base32Encode(decoded)).toBe(secret);
  });

  it("rejects invalid TOTP format/codes", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const now = 1700000000000;
    expect(verifyTotp(secret, "000000", now)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now)).toBeNull();
    expect(verifyTotp(secret, "12345", now)).toBeNull();
    expect(verifyTotp(secret, "1234567", now)).toBeNull();
    const detail = verifyTotpDetailed(secret, "000000", now);
    expect(detail.ok).toBe(false);
    expect(detail.matchedStep).toBeNull();
  });

  it("accepts a valid current code and rejects wrong code / out-of-window replay", () => {
    const secret = generateMfaSecret();
    const now = 1700000000000;
    const code = totp(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(secret, code, now)).not.toBeNull();
    expect(verifyTotp(secret, "000000", now)).toBeNull();
    // clock skew within window
    expect(verifyTotp(secret, code, now + 30_000)).not.toBeNull();
    // outside window
    expect(verifyTotp(secret, code, now + 90_000)).toBeNull();
  });

  it("reports matched step for replay protection", () => {
    const secret = generateMfaSecret();
    const now = 1700000000000;
    const code = totp(secret, now);
    const detail = verifyTotpDetailed(secret, code, now);
    expect(detail.ok).toBe(true);
    expect(detail.matchedStep).toBe(Math.floor(now / 1000 / 30));
  });

  it("builds an otpauth URI", () => {
    const uri = buildOtpAuthUri("JBSWY3DPEHPK3PXP", "admin@example.com");
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
    expect(uri).toContain("issuer=ALAMINN");
    expect(uri).toContain("admin%40example.com");
  });

  it("generates, hashes, verifies and consumes recovery codes once", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "test-mfa-encryption-key-0123456789abcdef0123456789abcdef");
    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    const hashes = hashRecoveryCodes(codes);
    expect(hashes).toHaveLength(8);
    expect(hashes[0]).toMatch(/^(?:v2d?:[a-f0-9]{8}:)?[a-f0-9]{64}$/);

    const first = verifyAndConsumeRecoveryCode(hashes, codes[0]);
    expect(first.ok).toBe(true);
    expect(first.remainingHashes).toHaveLength(7);

    // replay rejected
    const replay = verifyAndConsumeRecoveryCode(first.remainingHashes, codes[0]);
    expect(replay.ok).toBe(false);
    expect(replay.remainingHashes).toHaveLength(7);

    // wrong code rejected
    const wrong = verifyAndConsumeRecoveryCode(first.remainingHashes, "AAAAA-BBBBB");
    expect(wrong.ok).toBe(false);
  });

  it("serializes and parses recovery code hashes", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "test-mfa-encryption-key-0123456789abcdef0123456789abcdef");
    const hashes = hashRecoveryCodes(generateRecoveryCodes(3));
    const serialized = serializeRecoveryCodeHashes(hashes);
    expect(parseRecoveryCodeHashes(serialized)).toEqual(hashes);
    expect(parseRecoveryCodeHashes(null)).toEqual([]);
    expect(parseRecoveryCodeHashes("not-json")).toEqual([]);
  });

  it("encrypts and decrypts MFA secrets (envelope)", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "test-mfa-encryption-key-0123456789abcdef0123456789abcdef");
    vi.stubEnv("NODE_ENV", "test");
    const secret = generateMfaSecret();
    const encrypted = encryptMfaSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith("v2:") || encrypted.startsWith("v2d:") || encrypted.startsWith("v1:")).toBe(true);
    expect(decryptMfaSecret(encrypted)).toBe(secret);
    expect(decryptMfaSecret("garbage")).toBeNull();
  });
});
