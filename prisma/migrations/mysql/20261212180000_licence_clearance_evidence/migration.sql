-- Licence clearance workflow, evidence and integration-test records.
--
-- Additive only. Every new PlatformService column carries a default, so the
-- existing row is valid without a backfill: a service with no clearance
-- enquiry starts at NO_REQUEST, which is the true state.

ALTER TABLE `PlatformService` ADD COLUMN `licenceClearanceState` VARCHAR(191) NOT NULL DEFAULT 'NO_REQUEST';
ALTER TABLE `PlatformService` ADD COLUMN `licenceRequestSentAt` DATETIME(3);
ALTER TABLE `PlatformService` ADD COLUMN `licenceRequestChannel` VARCHAR(191);
ALTER TABLE `PlatformService` ADD COLUMN `licenceRequestRef` VARCHAR(191);
ALTER TABLE `PlatformService` ADD COLUMN `licenceResponseText` LONGTEXT;
ALTER TABLE `PlatformService` ADD COLUMN `licenceRespondedAt` DATETIME(3);
ALTER TABLE `PlatformService` ADD COLUMN `licenceEvidencePath` VARCHAR(191);
ALTER TABLE `PlatformService` ADD COLUMN `technicalStatus` VARCHAR(191) NOT NULL DEFAULT 'UNASSESSED';
ALTER TABLE `PlatformService` ADD COLUMN `technicalNote` LONGTEXT;
ALTER TABLE `PlatformService` ADD COLUMN `deploymentReadiness` VARCHAR(191) NOT NULL DEFAULT 'NOT_READY';
ALTER TABLE `PlatformService` ADD COLUMN `deploymentNote` LONGTEXT;

CREATE TABLE `PlatformLicenceEvidence` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `serviceId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `rightRef` VARCHAR(191),
    `title` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `sourceRef` VARCHAR(191),
    `filePath` VARCHAR(191),
    `sha256` VARCHAR(191),
    `documentVersion` VARCHAR(191),
    `summary` LONGTEXT,
    `recordedById` VARCHAR(191),
    `recordedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT `PlatformLicenceEvidence_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `PlatformService` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE INDEX `PlatformLicenceEvidence_serviceId_kind_idx` ON `PlatformLicenceEvidence`(`serviceId`, `kind`);

CREATE TABLE `PlatformIntegrationTest` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `serviceId` VARCHAR(191) NOT NULL,
    `capabilityKey` VARCHAR(191),
    `transport` VARCHAR(191) NOT NULL,
    `target` VARCHAR(191) NOT NULL,
    `outcome` VARCHAR(191) NOT NULL,
    `detail` LONGTEXT,
    `evidenceUrl` VARCHAR(191),
    `blockedReason` LONGTEXT,
    `ownedEnvironment` TINYINT(1) NOT NULL DEFAULT 0,
    `runById` VARCHAR(191),
    `runAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT `PlatformIntegrationTest_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `PlatformService` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE INDEX `PlatformIntegrationTest_serviceId_runAt_idx` ON `PlatformIntegrationTest`(`serviceId`, `runAt`);
