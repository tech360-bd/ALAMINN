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

ALTER TABLE "Article" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
ALTER TABLE "Article" ADD COLUMN "journalSection" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Article" ADD COLUMN "sourceUrl" TEXT;
ALTER TABLE "Article" ADD COLUMN "embedUrl" TEXT;
ALTER TABLE "Article" ADD COLUMN "coverAlt" TEXT;
ALTER TABLE "Article" ADD COLUMN "coverFocus" TEXT;
ALTER TABLE "Article" ADD COLUMN "coverCaption" TEXT;
ALTER TABLE "Article" ADD COLUMN "coverRatio" TEXT;
ALTER TABLE "Article" ADD COLUMN "gallery" TEXT;
CREATE INDEX "Article_status_visibility_idx" ON "Article"("status", "visibility");
CREATE INDEX "Article_journalSection_idx" ON "Article"("journalSection");

ALTER TABLE "CaseStudy" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'published';
ALTER TABLE "CaseStudy" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
ALTER TABLE "CaseStudy" ADD COLUMN "coverImage" TEXT;
ALTER TABLE "CaseStudy" ADD COLUMN "coverAlt" TEXT;
ALTER TABLE "CaseStudy" ADD COLUMN "coverFocus" TEXT;
ALTER TABLE "CaseStudy" ADD COLUMN "coverCaption" TEXT;
ALTER TABLE "CaseStudy" ADD COLUMN "coverRatio" TEXT;
CREATE INDEX "CaseStudy_status_visibility_idx" ON "CaseStudy"("status", "visibility");

ALTER TABLE "CmsEntry" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
CREATE INDEX "CmsEntry_status_visibility_idx" ON "CmsEntry"("status", "visibility");

ALTER TABLE "MediaAsset" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'public';
CREATE INDEX "MediaAsset_url_idx" ON "MediaAsset"("url");

ALTER TABLE "FamilyPost" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE "FamilyPost" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'private';
ALTER TABLE "FamilyPost" ADD COLUMN "ownerApproved" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FamilyPost" ADD COLUMN "approvedAt" DATETIME;
ALTER TABLE "FamilyPost" ADD COLUMN "approvedBy" TEXT;
ALTER TABLE "FamilyPost" ADD COLUMN "category" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FamilyPost" ADD COLUMN "tags" TEXT;
ALTER TABLE "FamilyPost" ADD COLUMN "gallery" TEXT;
ALTER TABLE "FamilyPost" ADD COLUMN "imageFocus" TEXT;
ALTER TABLE "FamilyPost" ADD COLUMN "imageCaption" TEXT;
CREATE INDEX "FamilyPost_status_visibility_idx" ON "FamilyPost"("status", "visibility");
