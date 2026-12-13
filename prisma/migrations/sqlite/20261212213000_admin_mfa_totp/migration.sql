-- Admin MFA (TOTP) for Super Admin accounts (additive).
-- Adds MFA state fields; existing users remain mfaEnabled=false.
-- Rollback: SQLite table rebuild required to drop columns; prefer leaving columns unused.

ALTER TABLE "User" ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "mfaSecretEncrypted" TEXT;
ALTER TABLE "User" ADD COLUMN "mfaPendingSecretEncrypted" TEXT;
ALTER TABLE "User" ADD COLUMN "mfaRecoveryCodesHash" TEXT;
ALTER TABLE "User" ADD COLUMN "mfaEnrolledAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "mfaLastUsedStep" INTEGER;
