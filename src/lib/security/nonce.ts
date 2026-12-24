/**
 * Per-response CSP nonce generation.
 *
 * Nonces are generated per response in `src/proxy.ts`, propagated to server
 * components via the `x-nonce` request header, and replace `'unsafe-inline'`
 * in `script-src` in all environments. `style-src 'unsafe-inline'` is retained
 * for Next.js inline styles; development additionally allows `'unsafe-eval'`
 * and the preview `frame-ancestors` allowlist.
 */
import { randomBytes } from "node:crypto";

export function generateNonce(): string {
  return randomBytes(16).toString("base64");
}

export function isValidNonceShape(value: string): boolean {
  // 16 random bytes -> 24-char base64 (with padding), charset [A-Za-z0-9+/=]
  return /^[A-Za-z0-9+/]{22}==$/.test(value);
}
