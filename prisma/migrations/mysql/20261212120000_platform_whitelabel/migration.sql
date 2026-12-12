-- White-label platform layer, MySQL equivalent. Additive only.

CREATE TABLE `PlatformService` (
    `id` VARCHAR(191) NOT NULL,
    `integrationId` VARCHAR(191) NOT NULL,
    `publicName` VARCHAR(191) NOT NULL DEFAULT 'Alaminn Desktop Intelligence',
    `publicSlug` VARCHAR(191) NOT NULL DEFAULT 'desktop-intelligence',
    `publicCategory` VARCHAR(191) NOT NULL DEFAULT 'AI Solutions',
    `publicTagline` VARCHAR(191) NOT NULL DEFAULT '',
    `publicDescription` TEXT NOT NULL,
    `providerName` VARCHAR(191) NOT NULL DEFAULT '',
    `providerProduct` VARCHAR(191) NOT NULL DEFAULT '',
    `providerRepoUrl` VARCHAR(191) NULL,
    `providerSiteUrl` VARCHAR(191) NULL,
    `licenceName` VARCHAR(191) NOT NULL DEFAULT '',
    `licenceVersion` VARCHAR(191) NOT NULL DEFAULT '',
    `licenceHolder` VARCHAR(191) NOT NULL DEFAULT '',
    `licenceVerifiedOn` DATETIME(3) NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `published` BOOLEAN NOT NULL DEFAULT false,
    `healthStatus` VARCHAR(191) NOT NULL DEFAULT 'unchecked',
    `healthCheckedAt` DATETIME(3) NULL,
    `healthDetail` TEXT NULL,
    `updatedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PlatformService_integrationId_key`(`integrationId`),
    UNIQUE INDEX `PlatformService_publicSlug_key`(`publicSlug`),
    INDEX `PlatformService_enabled_idx`(`enabled`),
    INDEX `PlatformService_healthStatus_idx`(`healthStatus`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PlatformIncident` (
    `id` VARCHAR(191) NOT NULL,
    `serviceId` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL DEFAULT 'open',
    `kind` VARCHAR(191) NOT NULL DEFAULT 'error',
    `summary` TEXT NOT NULL,
    `detail` TEXT NULL,
    `detectedBy` VARCHAR(191) NOT NULL DEFAULT 'manual',
    `resolvedAt` DATETIME(3) NULL,
    `resolvedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `PlatformIncident_serviceId_state_idx`(`serviceId`, `state`),
    INDEX `PlatformIncident_kind_createdAt_idx`(`kind`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `PlatformIncident` ADD CONSTRAINT `PlatformIncident_serviceId_fkey`
    FOREIGN KEY (`serviceId`) REFERENCES `PlatformService`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `BrahmaFeature` ADD COLUMN `capabilityStatus` VARCHAR(191) NOT NULL DEFAULT 'LICENCE_REQUIRED';
ALTER TABLE `BrahmaFeature` ADD COLUMN `evidenceUrl` TEXT NULL;
ALTER TABLE `BrahmaFeature` ADD COLUMN `verifiedAt` DATETIME(3) NULL;
ALTER TABLE `BrahmaFeature` ADD COLUMN `licenceCleared` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `BrahmaFeature` ADD COLUMN `publicTitle` VARCHAR(191) NULL;
ALTER TABLE `BrahmaFeature` ADD COLUMN `publicSummary` TEXT NULL;
