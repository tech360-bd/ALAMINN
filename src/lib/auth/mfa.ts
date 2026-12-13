/**
 * Admin MFA (TOTP + recovery codes) for SUPER_ADMIN accounts.
 *
 * - TOTP: RFC 6238 / RFC 4226, SHA-1, 6 digits, 30-second period, ±1 step window.
 * - Secrets are encrypted at rest via the existing token envelope crypto.
 * - Recovery codes are random one-time codes; only SHA-256 hashes are stored.
 * - No external OTP dependency; uses node:crypto only.
 */
import { createHmac, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { decryptToken, encryptToken } from "@/lib/social/crypto";

export const MFA_ISSUER = "ALAMINN";
export const MFA_DIGITS = 6;
export const MFA_PERIOD_SECONDS = 30;
export const MFA_WINDOW_STEPS = 1; // +/- 1 period for clock skew
export const MFA_SECRET_BYTES = 20; // 160-bit secret (RFC 4226 recommendation)
export const MFA_RECOVERY_CODE_COUNT = 8;
export const MFA_RECOVERY_CODE_BYTES = 5; // 10 hex chars grouped
export const MFA_PENDING_TTL_MS = 10 * 60 * 1000;
export const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateMfaSecret(): string {
  return base32Encode(randomBytes(MFA_SECRET_BYTES));
}

export function encryptMfaSecret(secretBase32: string): string {
  return encryptToken(secretBase32);
}

export function decryptMfaSecret(payload: string | null | undefined): string | null {
  const plain = decryptToken(payload);
  if (!plain) return null;
  const normalized = plain.toUpperCase().replace(/[^A-Z2-7]/g, "");
  if (normalized.length < 16) return null;
  return normalized;
}

function hotp(secretBase32: string, counter: number, digits = MFA_DIGITS): string {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  // write counter as big-endian 64-bit
  let tmp = Math.floor(counter);
  for (let i = 7; i >= 0; i--) {
    buf[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(code % mod).padStart(digits, "0");
}

export function totp(secretBase32: string, nowMs = Date.now(), stepSeconds = MFA_PERIOD_SECONDS): string {
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  return hotp(secretBase32, counter);
}

export function verifyTotp(
  secretBase32: string,
  token: string,
  nowMs = Date.now(),
  windowSteps = MFA_WINDOW_STEPS,
): boolean {
  return verifyTotpDetailed(secretBase32, token, nowMs, windowSteps).ok;
}

export function verifyTotpDetailed(
  secretBase32: string,
  token: string,
  nowMs = Date.now(),
  windowSteps = MFA_WINDOW_STEPS,
): { ok: boolean; matchedStep: number | null } {
  const normalized = String(token || "").replace(/[\s-]/g, "");
  if (!/^\d{6}$/.test(normalized)) return { ok: false, matchedStep: null };
  const counter = Math.floor(nowMs / 1000 / MFA_PERIOD_SECONDS);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = counter + delta;
    const expected = hotp(secretBase32, step);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(normalized, "utf8");
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return { ok: true, matchedStep: step };
    }
  }
  return { ok: false, matchedStep: null };
}

export function buildOtpAuthUri(secretBase32: string, accountEmail: string, issuer = MFA_ISSUER): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(MFA_DIGITS),
    period: String(MFA_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCodes(count = MFA_RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(MFA_RECOVERY_CODE_BYTES).toString("hex").toUpperCase(); // 10 chars
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(input: string): string {
  return String(input || "").toUpperCase().replace(/[^A-F0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  // Hash with a domain separator so these hashes are not interchangeable elsewhere.
  return createHash("sha256").update(`alaminn:mfa-recovery:v1:${normalized}`).digest("hex");
}

export function hashRecoveryCodes(codes: string[]): string[] {
  return codes.map(hashRecoveryCode);
}

export function verifyAndConsumeRecoveryCode(
  storedHashes: string[] | null | undefined,
  input: string,
): { ok: boolean; remainingHashes: string[] } {
  const hashes = Array.isArray(storedHashes) ? storedHashes.filter((h) => typeof h === "string") : [];
  const candidate = hashRecoveryCode(input);
  const idx = hashes.findIndex((h) => {
    const a = Buffer.from(h, "utf8");
    const b = Buffer.from(candidate, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (idx === -1) return { ok: false, remainingHashes: hashes };
  const remaining = hashes.slice();
  remaining.splice(idx, 1);
  return { ok: true, remainingHashes: remaining };
}

export function parseRecoveryCodeHashes(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
  } catch {
    return [];
  }
}

export function serializeRecoveryCodeHashes(hashes: string[]): string {
  return JSON.stringify(hashes);
}

export function constantTimeEqualString(a: string, b: string): boolean {
  const aa = Buffer.from(String(a), "utf8");
  const bb = Buffer.from(String(b), "utf8");
  if (aa.length !== bb.length) return false;
  return timingSafeEqual(aa, bb);
}
