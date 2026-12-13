import { describe, it, expect } from "vitest";
import { generateNonce, isValidNonceShape } from "@/lib/security/nonce";

describe("CSP nonce", () => {
  it("generates 16-byte base64 nonces with valid shape", () => {
    for (let i = 0; i < 20; i++) {
      const n = generateNonce();
      expect(isValidNonceShape(n)).toBe(true);
      expect(n).toHaveLength(24);
    }
  });

  it("nonces are unique per response (no reuse)", () => {
    const seen = new Set(Array.from({ length: 500 }, () => generateNonce()));
    expect(seen.size).toBe(500);
  });

  it("rejects malformed nonce shapes", () => {
    expect(isValidNonceShape("short")).toBe(false);
    expect(isValidNonceShape("".padEnd(24, "A"))).toBe(false);
    expect(isValidNonceShape("AAAAAAAAAAAAAAAAAAAAAA==")).toBe(true);
  });
});
