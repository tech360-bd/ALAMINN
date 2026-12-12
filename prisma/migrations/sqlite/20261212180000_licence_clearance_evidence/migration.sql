-- Licence clearance workflow, evidence and integration-test records.
--
-- Additive only. Every new PlatformService column carries a default, so the
-- existing row is valid without a backfill: a service with no clearance
-- enquiry starts at NO_REQUEST, which is the true state.

ALTER TABLE "PlatformService" ADD COLUMN "licenceClearanceState" TEXT NOT NULL DEFAULT 'NO_REQUEST';
ALTER TABLE "PlatformService" ADD COLUMN "licenceRequestSentAt" DATETIME;
ALTER TABLE "PlatformService" ADD COLUMN "licenceRequestChannel" TEXT;
ALTER TABLE "PlatformService" ADD COLUMN "licenceRequestRef" TEXT;
ALTER TABLE "PlatformService" ADD COLUMN "licenceResponseText" TEXT;
ALTER TABLE "PlatformService" ADD COLUMN "licenceRespondedAt" DATETIME;
ALTER TABLE "PlatformService" ADD COLUMN "licenceEvidencePath" TEXT;
ALTER TABLE "PlatformService" ADD COLUMN "technicalStatus" TEXT NOT NULL DEFAULT 'UNASSESSED';
ALTER TABLE "PlatformService" ADD COLUMN "technicalNote" TEXT;
ALTER TABLE "PlatformService" ADD COLUMN "deploymentReadiness" TEXT NOT NULL DEFAULT 'NOT_READY';
ALTER TABLE "PlatformService" ADD COLUMN "deploymentNote" TEXT;

CREATE TABLE "PlatformLicenceEvidence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serviceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "rightRef" TEXT,
    "title" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "filePath" TEXT,
    "sha256" TEXT,
    "documentVersion" TEXT,
    "summary" TEXT,
    "recordedById" TEXT,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformLicenceEvidence_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "PlatformService" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PlatformLicenceEvidence_serviceId_kind_idx" ON "PlatformLicenceEvidence"("serviceId", "kind");

CREATE TABLE "PlatformIntegrationTest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serviceId" TEXT NOT NULL,
    "capabilityKey" TEXT,
    "transport" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "detail" TEXT,
    "evidenceUrl" TEXT,
    "blockedReason" TEXT,
    "ownedEnvironment" BOOLEAN NOT NULL DEFAULT false,
    "runById" TEXT,
    "runAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformIntegrationTest_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "PlatformService" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PlatformIntegrationTest_serviceId_runAt_idx" ON "PlatformIntegrationTest"("serviceId", "runAt");
