-- White-label platform layer. Additive only: no existing table is altered in a
-- destructive way, no column is dropped, and every new column on BrahmaFeature
-- carries a default so existing rows remain valid.

-- ─── PlatformService ─────────────────────────────────────────────────────
CREATE TABLE "PlatformService" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "integrationId" TEXT NOT NULL,
    "publicName" TEXT NOT NULL DEFAULT 'Alaminn Desktop Intelligence',
    "publicSlug" TEXT NOT NULL DEFAULT 'desktop-intelligence',
    "publicCategory" TEXT NOT NULL DEFAULT 'AI Solutions',
    "publicTagline" TEXT NOT NULL DEFAULT '',
    "publicDescription" TEXT NOT NULL DEFAULT '',
    "providerName" TEXT NOT NULL DEFAULT '',
    "providerProduct" TEXT NOT NULL DEFAULT '',
    "providerRepoUrl" TEXT,
    "providerSiteUrl" TEXT,
    "licenceName" TEXT NOT NULL DEFAULT '',
    "licenceVersion" TEXT NOT NULL DEFAULT '',
    "licenceHolder" TEXT NOT NULL DEFAULT '',
    "licenceVerifiedOn" DATETIME,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "healthStatus" TEXT NOT NULL DEFAULT 'unchecked',
    "healthCheckedAt" DATETIME,
    "healthDetail" TEXT,
    "updatedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "PlatformService_integrationId_key" ON "PlatformService"("integrationId");
CREATE UNIQUE INDEX "PlatformService_publicSlug_key" ON "PlatformService"("publicSlug");
CREATE INDEX "PlatformService_enabled_idx" ON "PlatformService"("enabled");
CREATE INDEX "PlatformService_healthStatus_idx" ON "PlatformService"("healthStatus");

-- ─── PlatformIncident ────────────────────────────────────────────────────
CREATE TABLE "PlatformIncident" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serviceId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'open',
    "kind" TEXT NOT NULL DEFAULT 'error',
    "summary" TEXT NOT NULL,
    "detail" TEXT,
    "detectedBy" TEXT NOT NULL DEFAULT 'manual',
    "resolvedAt" DATETIME,
    "resolvedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PlatformIncident_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "PlatformService" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PlatformIncident_serviceId_state_idx" ON "PlatformIncident"("serviceId", "state");
CREATE INDEX "PlatformIncident_kind_createdAt_idx" ON "PlatformIncident"("kind", "createdAt");

-- ─── BrahmaFeature: verification evidence ────────────────────────────────
-- Added with defaults so the nine existing rows stay valid. Existing rows land
-- on LICENCE_REQUIRED, which is the correct starting state: nothing has been
-- verified, so nothing may be advertised.
ALTER TABLE "BrahmaFeature" ADD COLUMN "capabilityStatus" TEXT NOT NULL DEFAULT 'LICENCE_REQUIRED';
ALTER TABLE "BrahmaFeature" ADD COLUMN "evidenceUrl" TEXT;
ALTER TABLE "BrahmaFeature" ADD COLUMN "verifiedAt" DATETIME;
ALTER TABLE "BrahmaFeature" ADD COLUMN "licenceCleared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BrahmaFeature" ADD COLUMN "publicTitle" TEXT;
ALTER TABLE "BrahmaFeature" ADD COLUMN "publicSummary" TEXT;
