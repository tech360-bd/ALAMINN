import { describe, it, expect } from "vitest";

// sessionSecret() is read lazily at call time; set a test-only value first.
process.env.SESSION_SECRET ??= "unit-test-mfa-secret-0123456789abcdef";

const {
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotp,
} = await import("@/lib/auth/mfa");

describe("TOTP (RFC 4226 vectors)", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // ASCII "12345678901234567890"
  const vectors = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
  it("matches all RFC 4226 test vectors", () => {
    vectors.forEach((code, i) => {
      expect(verifyTotp(secret, code, i * 30_000)).not.toBeNull();
    });
  });
  it("rejects wrong codes", () => {
    expect(verifyTotp(secret, "000000", 0)).toBeNull();
    expect(verifyTotp(secret, "12345", 0)).toBeNull();
  });
  it("generates 32-char base32 secrets", () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(s);
  });
});

describe("recovery codes", () => {
  it("generates XXXX-XXXX formatted codes", () => {
    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(new Set(codes).size).toBe(8);
  });

  it("consumes a code exactly once (replay fails)", () => {
    const codes = generateRecoveryCodes(3);
    const record = {
      enc: "unused",
      enabled: true,
      lastCounter: 0,
      recoveryHashes: codes.map(hashRecoveryCode),
    };
    const remaining = consumeRecoveryCode(record, codes[0]);
    expect(remaining).toHaveLength(2);
    // Second use of the same code must fail against the remaining set.
    expect(consumeRecoveryCode({ ...record, recoveryHashes: remaining! }, codes[0])).toBeNull();
    // Other codes still work.
    expect(consumeRecoveryCode({ ...record, recoveryHashes: remaining! }, codes[1])).not.toBeNull();
  });

  it("normalizes dashes/case and rejects wrong codes", () => {
    const codes = generateRecoveryCodes(1);
    expect(normalizeRecoveryCode(codes[0].toLowerCase())).toBe(normalizeRecoveryCode(codes[0]));
    const record = { enc: "x", enabled: true, lastCounter: 0, recoveryHashes: codes.map(hashRecoveryCode) };
    expect(consumeRecoveryCode(record, "ZZZZ-ZZZZ")).toBeNull();
    expect(consumeRecoveryCode(record, codes[0].toLowerCase())).not.toBeNull();
  });
});
