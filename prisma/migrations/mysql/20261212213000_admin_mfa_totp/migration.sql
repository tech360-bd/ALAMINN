-- Admin MFA (TOTP) for Super Admin accounts (additive).
-- Adds MFA state fields; existing users remain mfaEnabled=false.
-- Rollback: ALTER TABLE `User` DROP COLUMN ... (manual, only if no data depends on it).

ALTER TABLE `User` ADD COLUMN `mfaEnabled` TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE `User` ADD COLUMN `mfaSecretEncrypted` TEXT NULL;
ALTER TABLE `User` ADD COLUMN `mfaPendingSecretEncrypted` TEXT NULL;
ALTER TABLE `User` ADD COLUMN `mfaRecoveryCodesHash` TEXT NULL;
ALTER TABLE `User` ADD COLUMN `mfaEnrolledAt` DATETIME(3) NULL;
ALTER TABLE `User` ADD COLUMN `mfaLastUsedStep` INTEGER NULL;
