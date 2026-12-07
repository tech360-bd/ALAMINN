/**
 * Executive (Command Center) password-reset tokens.
 *
 * The raw token is emailed to the account owner and never stored. Only its
 * SHA-256 digest is persisted in `User.passwordResetToken`, so a database read
 * (backup, log, support export) cannot be replayed to take over an account.
 * A plain digest is sufficient because the token carries 256 bits of entropy;
 * slow hashing is reserved for low-entropy secrets such as passwords.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 random bytes, hex encoded (64 characters). */
export function newResetToken(): string {
  return randomBytes(32).toString("hex");
}

/** Digest stored in the database for a raw reset token. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Constant-time comparison of a presented token against a stored digest. */
export function resetTokenMatches(presented: string, storedDigest: string | null | undefined): boolean {
  if (typeof storedDigest !== "string" || storedDigest.length !== 64) return false;
  const a = Buffer.from(hashResetToken(presented), "hex");
  const b = Buffer.from(storedDigest, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
