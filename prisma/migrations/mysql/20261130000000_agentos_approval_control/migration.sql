-- Additive only. Unexecuted; production use requires review and separate approval.
ALTER TABLE `AgentOsApproval`
 ADD COLUMN `payloadDigest` LONGTEXT NULL,
 ADD COLUMN `nonce` VARCHAR(191) NULL,
 ADD COLUMN `consumedAt` DATETIME(3) NULL;
CREATE TABLE `AgentOsDraft` (
 `id` VARCHAR(191) NOT NULL, `taskId` VARCHAR(191) NOT NULL, `tool` VARCHAR(191) NOT NULL,
 `payload` LONGTEXT NOT NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'draft',
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), INDEX `AgentOsDraft_taskId_idx` (`taskId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
