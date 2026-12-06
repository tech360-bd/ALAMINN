-- Journal visibility, case-study covers and media privacy.
-- Additive only: every statement adds a column or an index; no table, row
-- or existing column is dropped, renamed or rewritten.
--
-- Defaults keep the current public behaviour of every existing row:
--   Article / CaseStudy / CmsEntry / MediaAsset -> visibility 'public'
--   CaseStudy                                  -> status 'published'
-- Family posts are the exception: they default to draft + private and
-- unapproved, so nothing a family post contains can become public until the
-- owner approves it.

ALTER TABLE `Article`
  ADD COLUMN `visibility` VARCHAR(191) NOT NULL DEFAULT 'public',
  ADD COLUMN `journalSection` VARCHAR(191) NOT NULL DEFAULT '',
  ADD COLUMN `sourceUrl` VARCHAR(500) NULL,
  ADD COLUMN `embedUrl` VARCHAR(500) NULL,
  ADD COLUMN `coverAlt` VARCHAR(500) NULL,
  ADD COLUMN `coverFocus` VARCHAR(191) NULL,
  ADD COLUMN `coverCaption` VARCHAR(500) NULL,
  ADD COLUMN `coverRatio` VARCHAR(191) NULL,
  ADD COLUMN `gallery` TEXT NULL;
CREATE INDEX `Article_status_visibility_idx` ON `Article` (`status`, `visibility`);
CREATE INDEX `Article_journalSection_idx` ON `Article` (`journalSection`);

ALTER TABLE `CaseStudy`
  ADD COLUMN `status` VARCHAR(191) NOT NULL DEFAULT 'published',
  ADD COLUMN `visibility` VARCHAR(191) NOT NULL DEFAULT 'public',
  ADD COLUMN `coverImage` VARCHAR(500) NULL,
  ADD COLUMN `coverAlt` VARCHAR(500) NULL,
  ADD COLUMN `coverFocus` VARCHAR(191) NULL,
  ADD COLUMN `coverCaption` VARCHAR(500) NULL,
  ADD COLUMN `coverRatio` VARCHAR(191) NULL;
CREATE INDEX `CaseStudy_status_visibility_idx` ON `CaseStudy` (`status`, `visibility`);

ALTER TABLE `CmsEntry`
  ADD COLUMN `visibility` VARCHAR(191) NOT NULL DEFAULT 'public';
CREATE INDEX `CmsEntry_status_visibility_idx` ON `CmsEntry` (`status`, `visibility`);

ALTER TABLE `MediaAsset`
  ADD COLUMN `visibility` VARCHAR(191) NOT NULL DEFAULT 'public';
CREATE INDEX `MediaAsset_url_idx` ON `MediaAsset` (`url`);

ALTER TABLE `FamilyPost`
  ADD COLUMN `status` VARCHAR(191) NOT NULL DEFAULT 'draft',
  ADD COLUMN `visibility` VARCHAR(191) NOT NULL DEFAULT 'private',
  ADD COLUMN `ownerApproved` TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN `approvedAt` DATETIME(3) NULL,
  ADD COLUMN `approvedBy` VARCHAR(191) NULL,
  ADD COLUMN `category` VARCHAR(191) NOT NULL DEFAULT '',
  ADD COLUMN `tags` VARCHAR(500) NULL,
  ADD COLUMN `gallery` TEXT NULL,
  ADD COLUMN `imageFocus` VARCHAR(191) NULL,
  ADD COLUMN `imageCaption` VARCHAR(500) NULL;
CREATE INDEX `FamilyPost_status_visibility_idx` ON `FamilyPost` (`status`, `visibility`);
