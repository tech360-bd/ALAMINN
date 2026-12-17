/**
 * At-rest secret encryption — AES-256-GCM with versioned envelopes and
 * cryptographic key separation (`INTEGRATION_ENCRYPTION_KEY` != `JWT_SECRET`).
 *
 * Envelope formats:
 *   - `v2:<iv>:<tag>:<data>`  — HKDF-SHA256 key derived from `INTEGRATION_ENCRYPTION_KEY`
 *   - `v2d:<iv>:<tag>:<data>` — HKDF-SHA256 domain-separated fallback key (dev/test or migration grace)
 *   - `v1:<iv>:<tag>:<data>`  — Legacy SHA-256(`AUTH_SECRET || JWT_SECRET`) envelope (read-compatible for rotation)
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "crypto";
import { resolveAuthSecret } from "@/lib/auth/secret";

const HKDF_SALT = Buffer.from("alaminn.info:secret-envelope:salt:v2", "utf8");
const HKDF_INFO_DEDICATED = Buffer.from("alaminn:integration-encryption-key:v2", "utf8");
const HKDF_INFO_FALLBACK = Buffer.from("alaminn:integration-fallback-key:v2d", "utf8");

function legacyV1Key(): Buffer {
  const secret = process.env.AUTH_SECRET || resolveAuthSecret();
  if (process.env.NODE_ENV === "production" && Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("A production encryption secret of at least 32 bytes is required");
  }
  return createHash("sha256").update(secret).digest();
}

function dedicatedV2Key(): Buffer | null {
  const raw = process.env.INTEGRATION_ENCRYPTION_KEY?.trim();
  if (!raw) return null;

  if (Buffer.byteLength(raw, "utf8") < 32) {
    throw new Error("INTEGRATION_ENCRYPTION_KEY must be at least 32 bytes.");
  }
  const jwtSecret = process.env.JWT_SECRET?.trim();
  const authSecret = process.env.AUTH_SECRET?.trim();
  if ((jwtSecret && raw === jwtSecret) || (authSecret && raw === authSecret)) {
    throw new Error(
      "INTEGRATION_ENCRYPTION_KEY must be distinct from JWT_SECRET and AUTH_SECRET.",
    );
  }

  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "utf8"), HKDF_SALT, HKDF_INFO_DEDICATED, 32));
}

function fallbackV2dKey(): Buffer {
  const baseSecret = process.env.AUTH_SECRET || resolveAuthSecret();
  if (process.env.NODE_ENV === "production") {
    if (Buffer.byteLength(baseSecret, "utf8") < 32) {
      throw new Error("A production encryption secret of at least 32 bytes is required");
    }
    // Fail closed in production unless the operator explicitly opts in to the
    // temporary migration fallback key.
    if (process.env.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK !== "true") {
      throw new Error(
        "INTEGRATION_ENCRYPTION_KEY (>= 32 bytes, distinct from JWT_SECRET/AUTH_SECRET) is required in production.",
      );
    }
  }
  return Buffer.from(
    hkdfSync("sha256", Buffer.from(baseSecret, "utf8"), HKDF_SALT, HKDF_INFO_FALLBACK, 32),
  );
}

export function isEncryptedTokenPayload(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.startsWith("v2:") || value.startsWith("v2d:") || value.startsWith("v1:");
}

export function encryptToken(plain: string): string {
  const dedicated = dedicatedV2Key();
  const version = dedicated ? "v2" : "v2d";
  const activeKey = dedicated ?? fallbackV2dKey();

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", activeKey, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    version,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    enc.toString("base64"),
  ].join(":");
}

export function decryptToken(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    const parts = payload.split(":");
    if (parts.length !== 4) return null;
    const [version, ivB64, tagB64, dataB64] = parts;

    let decryptionKey: Buffer | null = null;
    if (version === "v2") {
      decryptionKey = dedicatedV2Key();
    } else if (version === "v2d") {
      decryptionKey = fallbackV2dKey();
    } else if (version === "v1") {
      decryptionKey = legacyV1Key();
    }
    if (!decryptionKey) return null;

    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    // Require full 96-bit IV and 128-bit AES-GCM authentication tag (never accept truncated tags).
    if (iv.length !== 12 || tag.length !== 16) return null;

    const decipher = createDecipheriv("aes-256-gcm", decryptionKey, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

/** True when a stored ciphertext uses a legacy envelope and can be rotated to `v2:`. */
export function needsTokenReencryption(payload: string | null | undefined): boolean {
  if (!payload) return false;
  if (payload.startsWith("v1:")) return true;
  if (payload.startsWith("v2d:") && Boolean(process.env.INTEGRATION_ENCRYPTION_KEY?.trim())) {
    return true;
  }
  return false;
}

/** Re-encrypt a legacy `v1:` or `v2d:` ciphertext under the active key without exposing plaintext. */
export function rotateEncryptedToken(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const plain = decryptToken(payload);
  if (plain === null) return null;
  return encryptToken(plain);
}

/** Masked hint for UI: last 4 chars only. */
/** Safe encryption health probe; returns no keys, tokens or ciphertext. */
export function getTokenCryptoHealth() {
  const probe = `crypto-health:${randomBytes(16).toString("hex")}`;
  try {
    const ciphertext = encryptToken(probe);
    return {
      ok: decryptToken(ciphertext) === probe,
      keyMode: process.env.INTEGRATION_ENCRYPTION_KEY?.trim() ? "dedicated" as const : "auth-secret-fallback" as const,
      envelopeVersion: ciphertext.split(":", 1)[0] || "unknown",
    };
  } catch {
    return {
      ok: false,
      keyMode: process.env.INTEGRATION_ENCRYPTION_KEY?.trim() ? "dedicated" as const : "auth-secret-fallback" as const,
      envelopeVersion: null,
    };
  }
}

export function tokenHint(encrypted: string | null | undefined): string | null {
  const t = decryptToken(encrypted);
  return t ? `••••${t.slice(-4)}` : null;
}
