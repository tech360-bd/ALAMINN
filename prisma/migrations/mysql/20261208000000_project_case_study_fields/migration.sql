-- Project case-study fields: objectives, modules, challenges, roadmap, cover
-- description/focal point/caption/frame, hero picture with a phone variant
-- and a gallery of pictures with their own description, caption, credit,
-- focal point, phone variant and placement.
-- Additive only: every statement adds a nullable column; no table, row or
-- existing column is dropped, renamed or rewritten. The legacy comma
-- separated `gallery` column is left untouched.

ALTER TABLE `Project`
  ADD COLUMN `objectives` LONGTEXT NULL,
  ADD COLUMN `modules` LONGTEXT NULL,
  ADD COLUMN `challenges` LONGTEXT NULL,
  ADD COLUMN `roadmap` LONGTEXT NULL,
  ADD COLUMN `coverAlt` VARCHAR(500) NULL,
  ADD COLUMN `coverFocus` VARCHAR(191) NULL,
  ADD COLUMN `coverCaption` VARCHAR(500) NULL,
  ADD COLUMN `coverRatio` VARCHAR(191) NULL,
  ADD COLUMN `heroImage` VARCHAR(500) NULL,
  ADD COLUMN `heroAlt` VARCHAR(500) NULL,
  ADD COLUMN `heroFocus` VARCHAR(191) NULL,
  ADD COLUMN `heroCaption` VARCHAR(500) NULL,
  ADD COLUMN `heroRatio` VARCHAR(191) NULL,
  ADD COLUMN `heroMobileImage` VARCHAR(500) NULL,
  ADD COLUMN `heroMobileAlt` VARCHAR(500) NULL,
  ADD COLUMN `galleryItems` TEXT NULL;
