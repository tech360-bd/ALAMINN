-- Add the owner-editable family page: the page text, its members and its
-- updates. Additive only; no existing table or row is touched.
CREATE TABLE `FamilyPage` (
  `id` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL DEFAULT 'Family',
  `subtitle` VARCHAR(500) NOT NULL DEFAULT '',
  `intro` TEXT NOT NULL,
  `heroImage` VARCHAR(500) NULL,
  `heroAlt` VARCHAR(500) NULL,
  `visibility` VARCHAR(191) NOT NULL DEFAULT 'public',
  `noIndex` TINYINT(1) NOT NULL DEFAULT 1,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FamilyMember` (
  `id` VARCHAR(191) NOT NULL,
  `pageId` VARCHAR(191) NOT NULL DEFAULT 'family',
  `name` VARCHAR(191) NOT NULL,
  `relation` VARCHAR(191) NOT NULL DEFAULT '',
  `note` TEXT NOT NULL,
  `photoUrl` VARCHAR(500) NULL,
  `photoAlt` VARCHAR(500) NULL,
  `sortOrder` INT NOT NULL DEFAULT 0,
  `visible` TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `FamilyMember_pageId_sortOrder_idx` (`pageId`, `sortOrder`),
  CONSTRAINT `FamilyMember_pageId_fkey` FOREIGN KEY (`pageId`) REFERENCES `FamilyPage` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FamilyPost` (
  `id` VARCHAR(191) NOT NULL,
  `pageId` VARCHAR(191) NOT NULL DEFAULT 'family',
  `title` VARCHAR(191) NOT NULL,
  `body` TEXT NOT NULL,
  `imageUrl` VARCHAR(500) NULL,
  `imageAlt` VARCHAR(500) NULL,
  `sortOrder` INT NOT NULL DEFAULT 0,
  `visible` TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `FamilyPost_pageId_sortOrder_idx` (`pageId`, `sortOrder`),
  CONSTRAINT `FamilyPost_pageId_fkey` FOREIGN KEY (`pageId`) REFERENCES `FamilyPage` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
