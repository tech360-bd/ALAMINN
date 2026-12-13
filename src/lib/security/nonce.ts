/**
 * Per-response CSP nonce generation.
 *
 * Migration status: nonces are generated per response in src/proxy.ts,
 * propagated to server components via the `x-nonce` request header, and
 * added to `script-src`. `'unsafe-inline'` is retained during migration
 * (Next.js inline runtime scripts); remove it once every inline script
 * carries a nonce (tracked follow-up in proxy.ts CSP comments).
 */
import { randomBytes } from "node:crypto";

export function generateNonce(): string {
  return randomBytes(16).toString("base64");
}

export function isValidNonceShape(value: string): boolean {
  // 16 random bytes -> 24-char base64 (with padding), charset [A-Za-z0-9+/=]
  return /^[A-Za-z0-9+/]{22}==$/.test(value);
}
