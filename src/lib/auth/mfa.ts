/**
 * TOTP MFA for staff/admin accounts (RFC 4226/6238, HMAC-SHA1).
 *
 * Security properties:
 * - Secrets are AES-256-GCM encrypted at rest using HKDF-SHA256 versioned
 *   keys (`v2:<keyId>:<iv>:<tag>:<ct>` from `MFA_ENCRYPTION_KEY`, with
 *   optional `MFA_ENCRYPTION_KEY_PREVIOUS` for zero-downtime key rotation,
 *   domain-separated `v2d:` fallback, and read-only legacy `v1` support).
 * - Stored in the existing `Setting` table (`mfa_totp:<kind>:<accountId>`)
 *   with pending re-enrollments isolated at `mfa_totp_pending:<kind>:<accountId>`
 *   so starting setup never weakens or disables an active MFA factor.
 * - Corrupted MFA records fail closed (`MfaCorruptError`) — never treated as
 *   "MFA disabled".
 * - Atomic DB compare-and-swap (`updateMany` matching previous `value`) prevents
 *   concurrent TOTP replay and single-use recovery code double-spend on both
 *   SQLite and MariaDB.
 * - Signed 5-minute MFA challenges carry a `jti` (consumed strictly once via
 *   `Setting.key` uniqueness) and bind to `passwordHash` / `sessionVersion`.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { sessionSecret } from "@/lib/auth/session";

export type MfaKind = "staff" | "admin";

export interface MfaRecord {
  enc: string;
  enabled: boolean;
  lastCounter: number;
  /** Peppered hashes of one-time recovery codes; consumed atomically on use. */
  recoveryHashes?: string[];
}

export class MfaCorruptError extends Error {
  constructor(message = "MFA record is corrupted and login cannot proceed safely.") {
    super(message);
    this.name = "MfaCorruptError";
  }
}

export type MfaState =
  | { status: "none" }
  | { status: "ok"; record: MfaRecord; rawValue: string }
  | { status: "corrupt"; reason: string };

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MFA_HKDF_SALT = Buffer.from("alaminn.info:mfa:salt:v2", "utf8");
const MFA_TOTP_INFO = Buffer.from("alaminn:mfa-totp:v2", "utf8");
const MFA_TOTP_FALLBACK_INFO = Buffer.from("alaminn:mfa-totp-fallback:v2d", "utf8");
const MFA_RECOVERY_INFO = Buffer.from("alaminn:mfa-recovery:v2", "utf8");
const MFA_RECOVERY_FALLBACK_INFO = Buffer.from("alaminn:mfa-recovery-fallback:v2d", "utf8");
const MFA_CHALLENGE_INFO = Buffer.from("alaminn:mfa-challenge:v2", "utf8");

interface DerivedKey {
  scheme: "v2" | "v2d";
  keyId: string;
  key: Buffer;
}

function keyFingerprint(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}

function deriveHkdfKey(raw: string, info: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "utf8"), MFA_HKDF_SALT, info, 32));
}

function activeTotpKey(): DerivedKey {
  const dedicated = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (dedicated) {
    if (Buffer.byteLength(dedicated, "utf8") < 32) {
      throw new Error("MFA_ENCRYPTION_KEY must be at least 32 bytes.");
    }
    const key = deriveHkdfKey(dedicated, MFA_TOTP_INFO);
    return { scheme: "v2", keyId: keyFingerprint(key), key };
  }
  const key = deriveHkdfKey(sessionSecret(), MFA_TOTP_FALLBACK_INFO);
  return { scheme: "v2d", keyId: keyFingerprint(key), key };
}

function decryptionKeyCandidates(): Array<DerivedKey | { scheme: "v1"; key: Buffer }> {
  const candidates: Array<DerivedKey | { scheme: "v1"; key: Buffer }> = [];
  const primary = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (primary && Buffer.byteLength(primary, "utf8") >= 32) {
    const key = deriveHkdfKey(primary, MFA_TOTP_INFO);
    candidates.push({ scheme: "v2", keyId: keyFingerprint(key), key });
  }
  const previous = process.env.MFA_ENCRYPTION_KEY_PREVIOUS?.trim();
  if (previous && Buffer.byteLength(previous, "utf8") >= 32) {
    const key = deriveHkdfKey(previous, MFA_TOTP_INFO);
    candidates.push({ scheme: "v2", keyId: keyFingerprint(key), key });
  }
  try {
    const fallback = deriveHkdfKey(sessionSecret(), MFA_TOTP_FALLBACK_INFO);
    candidates.push({ scheme: "v2d", keyId: keyFingerprint(fallback), key: fallback });
    candidates.push({
      scheme: "v1",
      key: createHash("sha256").update(`mfa-totp:${sessionSecret()}`).digest(),
    });
  } catch {
    // Allow dedicated MFA_ENCRYPTION_KEY decryption even if SESSION_SECRET is unset.
  }
  return candidates;
}

function activeRecoveryKey(): DerivedKey {
  const dedicated = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (dedicated) {
    if (Buffer.byteLength(dedicated, "utf8") < 32) {
      throw new Error("MFA_ENCRYPTION_KEY must be at least 32 bytes.");
    }
    const key = deriveHkdfKey(dedicated, MFA_RECOVERY_INFO);
    return { scheme: "v2", keyId: keyFingerprint(key), key };
  }
  const key = deriveHkdfKey(sessionSecret(), MFA_RECOVERY_FALLBACK_INFO);
  return { scheme: "v2d", keyId: keyFingerprint(key), key };
}

function recoveryKeyCandidates(): Array<DerivedKey | { scheme: "v1" }> {
  const candidates: Array<DerivedKey | { scheme: "v1" }> = [];
  const primary = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (primary && Buffer.byteLength(primary, "utf8") >= 32) {
    const key = deriveHkdfKey(primary, MFA_RECOVERY_INFO);
    candidates.push({ scheme: "v2", keyId: keyFingerprint(key), key });
  }
  const previous = process.env.MFA_ENCRYPTION_KEY_PREVIOUS?.trim();
  if (previous && Buffer.byteLength(previous, "utf8") >= 32) {
    const key = deriveHkdfKey(previous, MFA_RECOVERY_INFO);
    candidates.push({ scheme: "v2", keyId: keyFingerprint(key), key });
  }
  try {
    const fallback = deriveHkdfKey(sessionSecret(), MFA_RECOVERY_FALLBACK_INFO);
    candidates.push({ scheme: "v2d", keyId: keyFingerprint(fallback), key: fallback });
    candidates.push({ scheme: "v1" });
  } catch {
    // Allow dedicated MFA_ENCRYPTION_KEY recovery verification even if SESSION_SECRET is unset.
  }
  return candidates;
}

function challengeKey(): Buffer {
  return deriveHkdfKey(sessionSecret(), MFA_CHALLENGE_INFO);
}

export function passwordStamp(passwordHash: string): string {
  return createHash("sha256").update(`mfa-pwd:${passwordHash}`).digest("hex").slice(0, 16);
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  const { scheme, keyId, key } = activeRecoveryKey();
  const digest = createHmac("sha256", key)
    .update(`mfa-recovery:${normalizeRecoveryCode(code)}`)
    .digest("hex");
  return `${scheme}:${keyId}:${digest}`;
}

function legacyHashRecoveryCode(code: string): string {
  return createHash("sha256")
    .update(`mfa-recovery:${sessionSecret()}:${normalizeRecoveryCode(code)}`)
    .digest("hex");
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(aHex) || !/^[0-9a-f]+$/i.test(bHex) || aHex.length !== bHex.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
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
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) return null;
  const candidates = recoveryKeyCandidates();

  for (let i = 0; i < hashes.length; i++) {
    const stored = hashes[i];
    if (stored.startsWith("v2:") || stored.startsWith("v2d:")) {
      const [scheme, keyId, digest] = stored.split(":");
      if (!scheme || !keyId || !digest) continue;
      for (const candidate of candidates) {
        if (candidate.scheme === "v1" || candidate.scheme !== scheme || candidate.keyId !== keyId) continue;
        const expected = createHmac("sha256", candidate.key)
          .update(`mfa-recovery:${normalized}`)
          .digest("hex");
        if (safeEqualHex(digest, expected)) {
          return hashes.filter((_, idx) => idx !== i);
        }
      }
    } else if (/^[0-9a-f]{64}$/i.test(stored)) {
      if (!candidates.some((c) => c.scheme === "v1")) continue;
      const expected = legacyHashRecoveryCode(code);
      if (safeEqualHex(stored, expected)) {
        return hashes.filter((_, idx) => idx !== i);
      }
    }
  }
  return null;
}

function storageKey(kind: MfaKind, accountId: string): string {
  return `mfa_totp:${kind}:${accountId}`;
}

function pendingStorageKey(kind: MfaKind, accountId: string): string {
  return `mfa_totp_pending:${kind}:${accountId}`;
}

function usedChallengeStorageKey(jti: string): string {
  const digest = createHash("sha256").update(`mfa-jti:${jti}`).digest("hex");
  return `mfa_challenge_used:${digest}`;
}

function encryptSecret(secret: string): string {
  const { scheme, keyId, key } = activeTotpKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${scheme}:${keyId}:${iv.toString("base64url")}:${tag.toString("base64url")}:${ct.toString("base64url")}`;
}

function decryptWithKey(key: Buffer, ivB: string, tagB: string, ctB: string): string {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB, "base64url")), decipher.final()]).toString("utf8");
}

function decryptSecret(enc: string): string {
  const candidates = decryptionKeyCandidates();
  if (enc.startsWith("v2:") || enc.startsWith("v2d:")) {
    const parts = enc.split(":");
    if (parts.length !== 5) throw new Error("Malformed versioned MFA secret");
    const [scheme, keyId, ivB, tagB, ctB] = parts;
    const matching = candidates.filter(
      (c): c is DerivedKey => c.scheme !== "v1" && c.scheme === scheme && c.keyId === keyId,
    );
    if (!matching.length) {
      throw new Error(`No MFA key available for ${scheme}:${keyId}`);
    }
    let lastError: unknown;
    for (const candidate of matching) {
      try {
        return decryptWithKey(candidate.key, ivB, tagB, ctB);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Failed to decrypt MFA secret");
  }

  // Legacy v1 format: `<iv>.<tag>.<ct>`
  const [ivB, tagB, ctB] = enc.split(".");
  if (!ivB || !tagB || !ctB) throw new Error("Malformed MFA secret");
  const legacy = candidates.find((c) => c.scheme === "v1");
  if (!legacy || legacy.scheme !== "v1") throw new Error("Legacy MFA decryption key unavailable");
  return decryptWithKey(legacy.key, ivB, tagB, ctB);
}

/** True when `enc` should be re-encrypted to the currently active versioned key. */
export function needsMfaReencryption(enc: string): boolean {
  const active = activeTotpKey();
  return !enc.startsWith(`${active.scheme}:${active.keyId}:`);
}

/** Decrypt with any accepted key (current, previous, fallback, v1) and re-encrypt with active key. */
export function reencryptTotpSecret(enc: string): string {
  return encryptSecret(decryptSecret(enc));
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += B32[(value << (5 - bits)) & 31];
  }
  return out;
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export const generateMfaSecret = generateTotpSecret;

export function base32Decode(secret: string): Buffer {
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

export function totp(secretBase32: string, atMs = Date.now()): string {
  return hotp(secretBase32, Math.floor(atMs / 30_000));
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

export function verifyTotpDetailed(
  secretBase32: string,
  code: string,
  atMs = Date.now(),
): { ok: boolean; matchedStep: number | null } {
  const matchedStep = verifyTotp(secretBase32, code, atMs);
  return { ok: matchedStep !== null, matchedStep };
}

export function otpauthUrl(email: string, secretBase32: string): string {
  const label = encodeURIComponent(`Alaminn.info:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=Alaminn.info&algorithm=SHA1&digits=6&period=30`;
}

export function buildOtpAuthUri(secretBase32: string, email: string, issuer = "ALAMINN"): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function encryptMfaSecret(secretBase32: string): string {
  return encryptSecret(secretBase32);
}

export function decryptMfaSecret(enc: string | null | undefined): string | null {
  if (!enc) return null;
  try {
    return decryptSecret(enc);
  } catch {
    return null;
  }
}

export function hashRecoveryCodes(codes: string[]): string[] {
  return codes.map((c) => hashRecoveryCode(c));
}

export function serializeRecoveryCodeHashes(hashes: string[]): string {
  return JSON.stringify(hashes);
}

export function parseRecoveryCodeHashes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((h) => typeof h === "string") ? parsed : [];
  } catch {
    return [];
  }
}

export function verifyAndConsumeRecoveryCode(
  hashes: string[],
  code: string,
): { ok: boolean; remainingHashes: string[] } {
  const remaining = consumeRecoveryCode({ enc: "", enabled: true, lastCounter: -1, recoveryHashes: hashes }, code);
  if (remaining === null) return { ok: false, remainingHashes: hashes };
  return { ok: true, remainingHashes: remaining };
}

function parseMfaRecord(rawValue: string): { ok: true; record: MfaRecord } | { ok: false; reason: string } {
  if (!rawValue || !rawValue.trim()) {
    return { ok: false, reason: "empty_record" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "not_an_object" };
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.enc !== "string" || !obj.enc.trim()) {
    return { ok: false, reason: "missing_secret" };
  }
  if (typeof obj.enabled !== "boolean") {
    return { ok: false, reason: "invalid_enabled_flag" };
  }
  const lastCounter = obj.lastCounter === undefined ? -1 : Number(obj.lastCounter);
  if (!Number.isFinite(lastCounter) || !Number.isInteger(lastCounter) || lastCounter < -1) {
    return { ok: false, reason: "invalid_counter" };
  }
  if (
    obj.recoveryHashes !== undefined &&
    (!Array.isArray(obj.recoveryHashes) || obj.recoveryHashes.some((h) => typeof h !== "string"))
  ) {
    return { ok: false, reason: "invalid_recovery_hashes" };
  }
  return {
    ok: true,
    record: {
      enc: obj.enc,
      enabled: obj.enabled,
      lastCounter,
      recoveryHashes: Array.isArray(obj.recoveryHashes) ? (obj.recoveryHashes as string[]) : [],
    },
  };
}

async function readMfaStateByKey(
  key: string,
  client: Pick<typeof db, "setting"> = db,
): Promise<MfaState> {
  const row = await client.setting.findUnique({ where: { key } });
  if (!row) return { status: "none" };
  const parsed = parseMfaRecord(row.value);
  if (!parsed.ok) return { status: "corrupt", reason: parsed.reason };
  return { status: "ok", record: parsed.record, rawValue: row.value };
}

export async function getMfaState(kind: MfaKind, accountId: string): Promise<MfaState> {
  return readMfaStateByKey(storageKey(kind, accountId));
}

/**
 * Returns `null` ONLY when no MFA row exists for this account.
 * Throws `MfaCorruptError` if a stored row is malformed so callers fail closed.
 */
export async function getMfaRecord(kind: MfaKind, accountId: string): Promise<MfaRecord | null> {
  const state = await getMfaState(kind, accountId);
  if (state.status === "none") return null;
  if (state.status === "corrupt") {
    throw new MfaCorruptError(`Corrupted MFA record (${state.reason})`);
  }
  return state.record;
}

export async function getPendingMfaRecord(kind: MfaKind, accountId: string): Promise<MfaRecord | null> {
  const state = await readMfaStateByKey(pendingStorageKey(kind, accountId));
  if (state.status === "none") return null;
  if (state.status === "corrupt") {
    throw new MfaCorruptError(`Corrupted pending MFA record (${state.reason})`);
  }
  return state.record;
}

export async function saveMfaRecord(kind: MfaKind, accountId: string, record: MfaRecord): Promise<void> {
  const key = storageKey(kind, accountId);
  const value = JSON.stringify(record);
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

export async function savePendingMfaRecord(kind: MfaKind, accountId: string, record: MfaRecord): Promise<void> {
  const key = pendingStorageKey(kind, accountId);
  const value = JSON.stringify({ ...record, enabled: false });
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

export async function clearMfaRecord(kind: MfaKind, accountId: string): Promise<void> {
  await db.setting.deleteMany({
    where: { key: { in: [storageKey(kind, accountId), pendingStorageKey(kind, accountId)] } },
  });
}

export async function clearPendingMfaRecord(kind: MfaKind, accountId: string): Promise<void> {
  await db.setting.deleteMany({ where: { key: pendingStorageKey(kind, accountId) } });
}

/**
 * Atomic compare-and-swap update for an MFA record.
 * Guarantees that concurrent TOTP verifications or recovery code redemptions
 * cannot replay the same factor value on SQLite or MariaDB.
 */
export async function updateMfaRecordAtomic<T>(
  kind: MfaKind,
  accountId: string,
  updater: (
    record: MfaRecord,
  ) =>
    | { commit: false; result: T }
    | { commit: true; next: MfaRecord; result: T },
  options: { maxAttempts?: number; tx?: Pick<typeof db, "setting"> } = {},
): Promise<
  | { status: "none" }
  | { status: "corrupt"; reason: string }
  | { status: "conflict" }
  | { status: "ok"; committed: boolean; result: T }
> {
  const key = storageKey(kind, accountId);
  const client = options.tx ?? db;
  const maxAttempts = options.tx ? 1 : (options.maxAttempts ?? 6);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const state = await readMfaStateByKey(key, client);
    if (state.status !== "ok") return state;
    const outcome = updater(state.record);
    if (!outcome.commit) {
      return { status: "ok", committed: false, result: outcome.result };
    }
    const nextValue = JSON.stringify(outcome.next);
    const updated = await client.setting.updateMany({
      where: { key, value: state.rawValue },
      data: { value: nextValue },
    });
    if (updated.count === 1) {
      return { status: "ok", committed: true, result: outcome.result };
    }
  }
  return { status: "conflict" };
}

export function encryptTotpSecret(secretBase32: string): string {
  return encryptSecret(secretBase32);
}

export function decryptTotpSecret(enc: string): string {
  return decryptSecret(enc);
}

export interface MfaChallengeBinding {
  passwordHash?: string;
  sessionVersion?: number;
}

/** Short-lived signed single-use challenge issued after a correct password when MFA is enabled. */
export async function createMfaChallenge(
  kind: MfaKind,
  accountId: string,
  binding: MfaChallengeBinding = {},
): Promise<string> {
  const jti = randomUUID();
  const payload: Record<string, unknown> = { kind };
  if (binding.passwordHash) payload.pwdStamp = passwordStamp(binding.passwordHash);
  if (typeof binding.sessionVersion === "number") payload.sv = binding.sessionVersion;

  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(accountId)
    .setJti(jti)
    .setIssuer("alaminn.info")
    .setAudience("alaminn-mfa")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(challengeKey());
}

export interface VerifiedMfaChallenge {
  kind: MfaKind;
  accountId: string;
  jti: string;
  pwdStamp?: string;
  sessionVersion?: number;
}

export async function verifyMfaChallenge(token: string): Promise<VerifiedMfaChallenge | null> {
  try {
    const { payload } = await jwtVerify(token, challengeKey(), {
      algorithms: ["HS256"],
      issuer: "alaminn.info",
      audience: "alaminn-mfa",
    });
    const kind = payload.kind;
    if ((kind !== "staff" && kind !== "admin") || !payload.sub || typeof payload.jti !== "string" || !payload.jti) {
      return null;
    }
    return {
      kind,
      accountId: payload.sub,
      jti: payload.jti,
      ...(typeof payload.pwdStamp === "string" ? { pwdStamp: payload.pwdStamp } : {}),
      ...(typeof payload.sv === "number" ? { sessionVersion: payload.sv } : {}),
    };
  } catch {
    return null;
  }
}

export async function isMfaChallengeUsed(
  jti: string,
  tx: Pick<typeof db, "setting"> = db,
): Promise<boolean> {
  const row = await tx.setting.findUnique({ where: { key: usedChallengeStorageKey(jti) } });
  return Boolean(row);
}

/**
 * Marks a challenge `jti` as consumed using `Setting.key`'s unique constraint.
 * Returns `false` if this challenge has already been redeemed.
 */
export async function consumeMfaChallengeOnce(
  jti: string,
  tx: Pick<typeof db, "setting"> = db,
): Promise<boolean> {
  const key = usedChallengeStorageKey(jti);
  try {
    await tx.setting.create({
      data: {
        key,
        value: JSON.stringify({ usedAt: new Date().toISOString() }),
      },
    });
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") return false;
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique constraint|duplicate entry/i.test(msg)) return false;
    throw err;
  }
}

export const generateMfaSecret = generateTotpSecret;
export const encryptMfaSecret = encryptTotpSecret;
export const decryptMfaSecret = (enc: string | null | undefined): string | null => { if (!enc) return null; try { return decryptTotpSecret(enc); } catch { return null; } };
export const buildOtpAuthUri = (secret: string, email: string) => otpauthUrl(email, secret);
export const verifyTotpDetailed = (secret: string, code: string) => { const step = verifyTotp(secret, code); return { ok: step !== null, matchedStep: step }; };
export const hashRecoveryCodes = (codes: string[]) => codes.map(hashRecoveryCode);
export const parseRecoveryCodeHashes = (raw: string | null | undefined): string[] => { if (!raw) return []; try { const p = JSON.parse(raw); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } };
export const serializeRecoveryCodeHashes = (hashes: string[]) => JSON.stringify(hashes);
export const verifyAndConsumeRecoveryCode = (hashes: string[], code: string) => { const h = hashRecoveryCode(code); const idx = hashes.indexOf(h); return idx === -1 ? { ok: false, remainingHashes: hashes } : { ok: true, remainingHashes: hashes.filter((_, i) => i !== idx) }; };
