-- Add the owner-editable family page: the page text, its members and its
-- updates. Additive only; no existing table or row is touched.
CREATE TABLE "FamilyPage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL DEFAULT 'Family',
  "subtitle" TEXT NOT NULL DEFAULT '',
  "intro" TEXT NOT NULL DEFAULT '',
  "heroImage" TEXT,
  "heroAlt" TEXT,
  "visibility" TEXT NOT NULL DEFAULT 'public',
  "noIndex" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "FamilyMember" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "pageId" TEXT NOT NULL DEFAULT 'family',
  "name" TEXT NOT NULL,
  "relation" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "photoUrl" TEXT,
  "photoAlt" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "visible" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "FamilyMember_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "FamilyPage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FamilyMember_pageId_sortOrder_idx" ON "FamilyMember" ("pageId", "sortOrder");

CREATE TABLE "FamilyPost" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "pageId" TEXT NOT NULL DEFAULT 'family',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "imageUrl" TEXT,
  "imageAlt" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "visible" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "FamilyPost_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "FamilyPage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FamilyPost_pageId_sortOrder_idx" ON "FamilyPost" ("pageId", "sortOrder");
