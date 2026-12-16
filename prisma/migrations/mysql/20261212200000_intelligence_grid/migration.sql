-- ALAMINN INTELLIGENCE GRID — core platform tables.
--
-- Additive only. No existing table is altered, so no existing row is touched and
-- a rollback is a DROP of these seven tables with nothing to restore.
--
-- Status columns carry defaults matching the honest starting state: a task is
-- CREATED, a capability is NOT_CONFIGURED, a sandbox is unavailable until the
-- host is actually checked, and an integration is not connected until a test
-- passes.

CREATE TABLE `GridTask` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `reference` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191),
    `requestedById` VARCHAR(191),
    `title` VARCHAR(191) NOT NULL,
    `objective` LONGTEXT NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'CREATED',
    `leadAgentSlug` VARCHAR(191),
    `plan` LONGTEXT,
    `approvalRequired` TINYINT(1) NOT NULL DEFAULT 1,
    `approvedById` VARCHAR(191),
    `approvedAt` DATETIME,
    `approvalRef` VARCHAR(191),
    `validationNote` LONGTEXT,
    `failureReason` LONGTEXT,
    `finishedAt` DATETIME,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `maxAttempts` INTEGER NOT NULL DEFAULT 3,
    `deadlineAt` DATETIME,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridTask_reference_key` ON `GridTask`(`reference`);
CREATE INDEX `GridTask_status_createdAt_idx` ON `GridTask`(`status`, `createdAt`);
CREATE INDEX `GridTask_tenantId_status_idx` ON `GridTask`(`tenantId`, `status`);

CREATE TABLE `GridTaskStep` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `taskId` VARCHAR(191) NOT NULL,
    `stepKey` VARCHAR(191) NOT NULL,
    `orderIndex` INTEGER NOT NULL,
    `agentSlug` VARCHAR(191),
    `kind` VARCHAR(191) NOT NULL DEFAULT 'reversible',
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `output` LONGTEXT,
    `errorMessage` LONGTEXT,
    `startedAt` DATETIME,
    `finishedAt` DATETIME,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT `GridTaskStep_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `GridTask` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridTaskStep_taskId_stepKey_key` ON `GridTaskStep`(`taskId`, `stepKey`);
CREATE INDEX `GridTaskStep_taskId_orderIndex_idx` ON `GridTaskStep`(`taskId`, `orderIndex`);

CREATE TABLE `GridProviderHealth` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `providerId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `httpStatus` INTEGER,
    `latencyMs` INTEGER,
    `errorCode` VARCHAR(191),
    `detail` LONGTEXT,
    `checkedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE INDEX `GridProviderHealth_providerId_checkedAt_idx` ON `GridProviderHealth`(`providerId`, `checkedAt`);

CREATE TABLE `GridCapability` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `key` VARCHAR(191) NOT NULL,
    `label` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL,
    `description` LONGTEXT NOT NULL,
    `providerId` VARCHAR(191),
    `status` VARCHAR(191) NOT NULL DEFAULT 'NOT_CONFIGURED',
    `statusNote` LONGTEXT,
    `lastTestedAt` DATETIME,
    `lastTestPassed` TINYINT(1),
    `publiclyListed` TINYINT(1) NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridCapability_key_key` ON `GridCapability`(`key`);
CREATE INDEX `GridCapability_status_idx` ON `GridCapability`(`status`);

CREATE TABLE `GridSandboxPolicy` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `name` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `available` TINYINT(1) NOT NULL DEFAULT 0,
    `cpuLimit` VARCHAR(191),
    `memoryLimitMb` INTEGER,
    `timeoutSec` INTEGER NOT NULL DEFAULT 60,
    `allowedEgress` LONGTEXT NOT NULL DEFAULT '[]',
    `mounts` LONGTEXT NOT NULL DEFAULT '[]',
    `checkedAt` DATETIME,
    `note` LONGTEXT,
    `updatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridSandboxPolicy_name_key` ON `GridSandboxPolicy`(`name`);

CREATE TABLE `GridSkill` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `slug` VARCHAR(191) NOT NULL,
    `version` VARCHAR(191) NOT NULL DEFAULT '0.1.0',
    `title` VARCHAR(191) NOT NULL,
    `purpose` LONGTEXT NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PROPOSED',
    `specification` LONGTEXT,
    `workspacePath` VARCHAR(191),
    `artefactSha256` VARCHAR(191),
    `analysisRef` VARCHAR(191),
    `testRunRef` VARCHAR(191),
    `securityRef` VARCHAR(191),
    `reviewedById` VARCHAR(191),
    `reviewRef` VARCHAR(191),
    `publishedAt` DATETIME,
    `rolledBackTo` VARCHAR(191),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridSkill_slug_version_key` ON `GridSkill`(`slug`, `version`);
CREATE INDEX `GridSkill_status_idx` ON `GridSkill`(`status`);

CREATE TABLE `GridIntegration` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `slug` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `baseUrl` VARCHAR(191),
    `allowedOperations` LONGTEXT NOT NULL DEFAULT '[]',
    `credentialRef` VARCHAR(191),
    `enabled` TINYINT(1) NOT NULL DEFAULT 0,
    `lastTestPassedAt` DATETIME,
    `lastTestError` LONGTEXT,
    `lastTestedAt` DATETIME,
    `updatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE UNIQUE INDEX `GridIntegration_slug_key` ON `GridIntegration`(`slug`);
CREATE INDEX `GridIntegration_kind_idx` ON `GridIntegration`(`kind`);
