-- Brahma AI Evo — external project listing (additive only).
--
-- Review against a production backup before applying.
--
-- Purely additive: five new tables, no ALTER, no DROP, no data rewrite.
-- Nothing from the upstream project is copied or hosted by this application;
-- these tables hold only the copy this site publishes about it, the enquiries
-- it receives, and the audit trail of who changed what.
--
-- The project row itself reuses the existing `Project` model
-- (slug = 'brahma-ai-evo'); there is deliberately no duplicate project table.

CREATE TABLE `BrahmaListing` (
  `id` VARCHAR(191) NOT NULL,
  `projectSlug` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'INFORMATION_ONLY',
  `headline` TEXT NOT NULL,
  `introduction` TEXT NOT NULL,
  `relationship` TEXT NOT NULL,
  `publicNotice` TEXT NULL,
  `licenceReviewStatus` VARCHAR(191) NOT NULL DEFAULT 'verified-restrictive',
  `licenceVerifiedOn` DATETIME(3) NULL,
  `permissionReference` TEXT NULL,
  `permissionGrantedOn` DATETIME(3) NULL,
  `permissionScope` TEXT NULL,
  `externalWebsiteUrl` TEXT NULL,
  `externalRepositoryUrl` TEXT NULL,
  `websiteCheckStatus` VARCHAR(191) NOT NULL DEFAULT 'unchecked',
  `websiteCheckedAt` DATETIME(3) NULL,
  `apiIntegrationStatus` VARCHAR(191) NOT NULL DEFAULT 'NONE',
  `apiIntegrationNote` TEXT NULL,
  `published` BOOLEAN NOT NULL DEFAULT TRUE,
  `updatedById` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `BrahmaListing_projectSlug_key`(`projectSlug`),
  INDEX `BrahmaListing_status_idx`(`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BrahmaFeature` (
  `id` VARCHAR(191) NOT NULL,
  `listingId` VARCHAR(191) NOT NULL,
  `key` VARCHAR(191) NOT NULL,
  `group` VARCHAR(191) NOT NULL DEFAULT '',
  `title` TEXT NOT NULL,
  `summary` TEXT NOT NULL,
  `source` TEXT NOT NULL,
  `verifiedByUs` BOOLEAN NOT NULL DEFAULT FALSE,
  `order` INTEGER NOT NULL DEFAULT 0,
  `published` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `BrahmaFeature_listingId_key_key`(`listingId`, `key`),
  INDEX `BrahmaFeature_listingId_order_idx`(`listingId`, `order`),
  PRIMARY KEY (`id`),
  CONSTRAINT `BrahmaFeature_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `BrahmaListing` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BrahmaFaq` (
  `id` VARCHAR(191) NOT NULL,
  `listingId` VARCHAR(191) NOT NULL,
  `question` TEXT NOT NULL,
  `answer` TEXT NOT NULL,
  `category` VARCHAR(191) NOT NULL DEFAULT 'General',
  `order` INTEGER NOT NULL DEFAULT 0,
  `published` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `BrahmaFaq_listingId_order_idx`(`listingId`, `order`),
  PRIMARY KEY (`id`),
  CONSTRAINT `BrahmaFaq_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `BrahmaListing` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BrahmaMedia` (
  `id` VARCHAR(191) NOT NULL,
  `listingId` VARCHAR(191) NOT NULL,
  `src` TEXT NOT NULL,
  `alt` TEXT NOT NULL,
  `caption` TEXT NULL,
  `credit` TEXT NULL,
  `focus` VARCHAR(191) NOT NULL DEFAULT '50% 50%',
  `ratio` VARCHAR(191) NOT NULL DEFAULT '16:9',
  `featured` BOOLEAN NOT NULL DEFAULT FALSE,
  `published` BOOLEAN NOT NULL DEFAULT FALSE,
  `order` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `BrahmaMedia_listingId_published_order_idx`(`listingId`, `published`, `order`),
  PRIMARY KEY (`id`),
  CONSTRAINT `BrahmaMedia_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `BrahmaListing` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BrahmaEnquiry` (
  `id` VARCHAR(191) NOT NULL,
  `reference` VARCHAR(191) NOT NULL,
  `name` VARCHAR(500) NOT NULL,
  `email` VARCHAR(500) NOT NULL,
  `organisation` VARCHAR(500) NULL,
  `country` VARCHAR(191) NULL,
  `category` VARCHAR(191) NOT NULL DEFAULT 'general',
  `message` TEXT NOT NULL,
  `privacyConsent` BOOLEAN NOT NULL DEFAULT FALSE,
  `consentAt` DATETIME(3) NULL,
  `policyVersion` VARCHAR(191) NULL,
  `ipHash` VARCHAR(191) NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'new',
  `adminNotes` TEXT NULL,
  `assignedToId` VARCHAR(191) NULL,
  `respondedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `BrahmaEnquiry_reference_key`(`reference`),
  INDEX `BrahmaEnquiry_status_createdAt_idx`(`status`, `createdAt`),
  INDEX `BrahmaEnquiry_email_idx`(`email`),
  INDEX `BrahmaEnquiry_category_idx`(`category`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BrahmaAuditLog` (
  `id` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191) NULL,
  `actorEmail` VARCHAR(500) NULL,
  `actorRole` VARCHAR(191) NULL,
  `action` VARCHAR(191) NOT NULL,
  `resource` VARCHAR(191) NOT NULL,
  `resourceId` VARCHAR(191) NULL,
  `meta` TEXT NULL,
  `ipHash` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `BrahmaAuditLog_createdAt_idx`(`createdAt`),
  INDEX `BrahmaAuditLog_resource_resourceId_idx`(`resource`, `resourceId`),
  INDEX `BrahmaAuditLog_actorId_idx`(`actorId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
