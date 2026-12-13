/**
 * TOTP MFA for staff/admin accounts (RFC 4226/6238, HMAC-SHA1).
 *
 * - Secrets are AES-256-GCM encrypted at rest (key derived from SESSION_SECRET)
 *   and stored in the existing Setting table under `mfa_totp:<kind>:<accountId>`
 *   — no schema migration required.
 * - A short-lived signed challenge (HS256 JWT, audience `alaminn-mfa`, 5 min)
 *   bridges password login → code verification without issuing a session first.
 * - Replay protection: the matched time-step counter must exceed the last used one.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { sessionSecret } from "@/lib/auth/session";

export type MfaKind = "staff" | "admin";

export interface MfaRecord {
  enc: string;
  enabled: boolean;
  lastCounter: number;
  /** SHA-256 hashes (peppered) of one-time recovery codes; consumed on use. */
  recoveryHashes?: string[];
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256")
    .update(`mfa-recovery:${sessionSecret()}:${normalizeRecoveryCode(code)}`)
    .digest("hex");
}

/** Generate one-time recovery codes (shown once to the user, stored only as hashes). */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = "";
    for (const byte of randomBytes(8)) raw += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

/** Returns remaining hashes (matched code consumed) or null when no code matches. */
export function consumeRecoveryCode(record: MfaRecord, code: string): string[] | null {
  const hashes = record.recoveryHashes ?? [];
  if (!hashes.length) return null;
  const presented = Buffer.from(hashRecoveryCode(code), "hex");
  for (let i = 0; i < hashes.length; i++) {
    const expected = Buffer.from(hashes[i], "hex");
    if (expected.length === presented.length && timingSafeEqual(expected, presented)) {
      return hashes.filter((_, idx) => idx !== i);
    }
  }
  return null;
}

function storageKey(kind: MfaKind, accountId: string): string {
  return `mfa_totp:${kind}:${accountId}`;
}

function encryptionKey(): Buffer {
  return createHash("sha256").update(`mfa-totp:${sessionSecret()}`).digest();
}

function encryptSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ct.toString("base64url")}`;
}

function decryptSecret(enc: string): string {
  const [ivB, tagB, ctB] = enc.split(".");
  if (!ivB || !tagB || !ctB) throw new Error("Malformed MFA secret");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB, "base64url")), decipher.final()]).toString("utf8");
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.replace(/[^A-Z2-7]/gi, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function hotp(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Returns the matched counter (now-step ±1) or null. Caller enforces replay via lastCounter. */
export function verifyTotp(secretBase32: string, code: string, atMs = Date.now()): number | null {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const counter = Math.floor(atMs / 30_000);
  for (const candidate of [counter - 1, counter, counter + 1]) {
    if (candidate < 0) continue;
    const expected = hotp(secretBase32, candidate);
    const a = Buffer.from(expected);
    const b = Buffer.from(clean);
    if (a.length === b.length && timingSafeEqual(a, b)) return candidate;
  }
  return null;
}

export function otpauthUrl(email: string, secretBase32: string): string {
  const label = encodeURIComponent(`Alaminn.info:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=Alaminn.info&algorithm=SHA1&digits=6&period=30`;
}

export async function getMfaRecord(kind: MfaKind, accountId: string): Promise<MfaRecord | null> {
  const row = await db.setting.findUnique({ where: { key: storageKey(kind, accountId) } });
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as MfaRecord;
    if (typeof parsed.enc !== "string") return null;
    return {
      enc: parsed.enc,
      enabled: parsed.enabled === true,
      lastCounter: Number(parsed.lastCounter ?? -1),
      recoveryHashes: Array.isArray(parsed.recoveryHashes) ? parsed.recoveryHashes.filter((h) => typeof h === "string") : [],
    };
  } catch {
    return null;
  }
}

export async function saveMfaRecord(kind: MfaKind, accountId: string, record: MfaRecord): Promise<void> {
  const key = storageKey(kind, accountId);
  const value = JSON.stringify(record);
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

export async function clearMfaRecord(kind: MfaKind, accountId: string): Promise<void> {
  await db.setting.deleteMany({ where: { key: storageKey(kind, accountId) } });
}

export function encryptTotpSecret(secretBase32: string): string {
  return encryptSecret(secretBase32);
}

export function decryptTotpSecret(enc: string): string {
  return decryptSecret(enc);
}

/** Short-lived signed challenge issued after a correct password when MFA is enabled. */
export async function createMfaChallenge(kind: MfaKind, accountId: string): Promise<string> {
  const key = createHash("sha256").update(`mfa-challenge:${sessionSecret()}`).digest();
  return new SignJWT({ kind })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(accountId)
    .setIssuer("alaminn.info")
    .setAudience("alaminn-mfa")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
}

export async function verifyMfaChallenge(token: string): Promise<{ kind: MfaKind; accountId: string } | null> {
  try {
    const key = createHash("sha256").update(`mfa-challenge:${sessionSecret()}`).digest();
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: "alaminn.info",
      audience: "alaminn-mfa",
    });
    const kind = payload.kind;
    if ((kind !== "staff" && kind !== "admin") || !payload.sub) return null;
    return { kind, accountId: payload.sub };
  } catch {
    return null;
  }
}
