-- Brahma AI Evo — external project listing.
--
-- Purely additive: five new tables, no ALTER, no DROP, no data rewrite.
-- Nothing from the upstream project is copied, hosted or referenced by file —
-- these tables hold only the copy this site publishes about it, the enquiries
-- it receives, and the audit trail of who changed what.
--
-- The project row itself reuses the existing `Project` model
-- (slug = 'brahma-ai-evo'); there is deliberately no duplicate project table.

-- CreateTable
CREATE TABLE "BrahmaListing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectSlug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INFORMATION_ONLY',
    "headline" TEXT NOT NULL DEFAULT '',
    "introduction" TEXT NOT NULL DEFAULT '',
    "relationship" TEXT NOT NULL DEFAULT '',
    "publicNotice" TEXT,
    "licenceReviewStatus" TEXT NOT NULL DEFAULT 'verified-restrictive',
    "licenceVerifiedOn" DATETIME,
    "permissionReference" TEXT,
    "permissionGrantedOn" DATETIME,
    "permissionScope" TEXT,
    "externalWebsiteUrl" TEXT,
    "externalRepositoryUrl" TEXT,
    "websiteCheckStatus" TEXT NOT NULL DEFAULT 'unchecked',
    "websiteCheckedAt" DATETIME,
    "apiIntegrationStatus" TEXT NOT NULL DEFAULT 'NONE',
    "apiIntegrationNote" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "BrahmaListing_projectSlug_key" ON "BrahmaListing"("projectSlug");

-- CreateIndex
CREATE INDEX "BrahmaListing_status_idx" ON "BrahmaListing"("status");

-- CreateTable
CREATE TABLE "BrahmaFeature" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listingId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "group" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "verifiedByUs" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BrahmaFeature_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "BrahmaListing" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BrahmaFeature_listingId_key_key" ON "BrahmaFeature"("listingId", "key");

-- CreateIndex
CREATE INDEX "BrahmaFeature_listingId_order_idx" ON "BrahmaFeature"("listingId", "order");

-- CreateTable
CREATE TABLE "BrahmaFaq" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listingId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "order" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BrahmaFaq_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "BrahmaListing" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BrahmaFaq_listingId_order_idx" ON "BrahmaFaq"("listingId", "order");

-- CreateTable
CREATE TABLE "BrahmaMedia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listingId" TEXT NOT NULL,
    "src" TEXT NOT NULL,
    "alt" TEXT NOT NULL,
    "caption" TEXT,
    "credit" TEXT,
    "focus" TEXT NOT NULL DEFAULT '50% 50%',
    "ratio" TEXT NOT NULL DEFAULT '16:9',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BrahmaMedia_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "BrahmaListing" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BrahmaMedia_listingId_published_order_idx" ON "BrahmaMedia"("listingId", "published", "order");

-- CreateTable
CREATE TABLE "BrahmaEnquiry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "organisation" TEXT,
    "country" TEXT,
    "category" TEXT NOT NULL DEFAULT 'general',
    "message" TEXT NOT NULL,
    "privacyConsent" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" DATETIME,
    "policyVersion" TEXT,
    "ipHash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "adminNotes" TEXT,
    "assignedToId" TEXT,
    "respondedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "BrahmaEnquiry_reference_key" ON "BrahmaEnquiry"("reference");

-- CreateIndex
CREATE INDEX "BrahmaEnquiry_status_createdAt_idx" ON "BrahmaEnquiry"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BrahmaEnquiry_email_idx" ON "BrahmaEnquiry"("email");

-- CreateIndex
CREATE INDEX "BrahmaEnquiry_category_idx" ON "BrahmaEnquiry"("category");

-- CreateTable
CREATE TABLE "BrahmaAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "actorRole" TEXT,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "resourceId" TEXT,
    "meta" TEXT,
    "ipHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "BrahmaAuditLog_createdAt_idx" ON "BrahmaAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "BrahmaAuditLog_resource_resourceId_idx" ON "BrahmaAuditLog"("resource", "resourceId");

-- CreateIndex
CREATE INDEX "BrahmaAuditLog_actorId_idx" ON "BrahmaAuditLog"("actorId");
