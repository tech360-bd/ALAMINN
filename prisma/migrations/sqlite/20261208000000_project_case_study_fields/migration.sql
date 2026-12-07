-- Project case-study fields: objectives, modules, challenges, roadmap, cover
-- description/focal point/caption/frame, hero picture with a phone variant
-- and a gallery of pictures with their own description, caption, credit,
-- focal point, phone variant and placement.
-- Additive only: every statement adds a nullable column; no table, row or
-- existing column is dropped, renamed or rewritten. The legacy comma
-- separated `gallery` column is left untouched.

ALTER TABLE "Project" ADD COLUMN "objectives" TEXT;
ALTER TABLE "Project" ADD COLUMN "modules" TEXT;
ALTER TABLE "Project" ADD COLUMN "challenges" TEXT;
ALTER TABLE "Project" ADD COLUMN "roadmap" TEXT;
ALTER TABLE "Project" ADD COLUMN "coverAlt" TEXT;
ALTER TABLE "Project" ADD COLUMN "coverFocus" TEXT;
ALTER TABLE "Project" ADD COLUMN "coverCaption" TEXT;
ALTER TABLE "Project" ADD COLUMN "coverRatio" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroImage" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroAlt" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroFocus" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroCaption" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroRatio" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroMobileImage" TEXT;
ALTER TABLE "Project" ADD COLUMN "heroMobileAlt" TEXT;
ALTER TABLE "Project" ADD COLUMN "galleryItems" TEXT;
