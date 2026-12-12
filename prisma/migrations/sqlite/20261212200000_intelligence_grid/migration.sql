-- ALAMINN INTELLIGENCE GRID — core platform tables.
--
-- Additive only. No existing table is altered, so no existing row is touched and
-- a rollback is a DROP of these seven tables with nothing to restore.
--
-- Status columns carry defaults matching the honest starting state: a task is
-- CREATED, a capability is NOT_CONFIGURED, a sandbox is unavailable until the
-- host is actually checked, and an integration is not connected until a test
-- passes.

CREATE TABLE "GridTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "tenantId" TEXT,
    "requestedById" TEXT,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "leadAgentSlug" TEXT,
    "plan" TEXT,
    "approvalRequired" BOOLEAN NOT NULL DEFAULT true,
    "approvedById" TEXT,
    "approvedAt" DATETIME,
    "approvalRef" TEXT,
    "validationNote" TEXT,
    "failureReason" TEXT,
    "finishedAt" DATETIME,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "deadlineAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "GridTask_reference_key" ON "GridTask"("reference");
CREATE INDEX "GridTask_status_createdAt_idx" ON "GridTask"("status", "createdAt");
CREATE INDEX "GridTask_tenantId_status_idx" ON "GridTask"("tenantId", "status");

CREATE TABLE "GridTaskStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "agentSlug" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'reversible',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "output" TEXT,
    "errorMessage" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GridTaskStep_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "GridTask" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GridTaskStep_taskId_stepKey_key" ON "GridTaskStep"("taskId", "stepKey");
CREATE INDEX "GridTaskStep_taskId_orderIndex_idx" ON "GridTaskStep"("taskId", "orderIndex");

CREATE TABLE "GridProviderHealth" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "providerId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "errorCode" TEXT,
    "detail" TEXT,
    "checkedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "GridProviderHealth_providerId_checkedAt_idx" ON "GridProviderHealth"("providerId", "checkedAt");

CREATE TABLE "GridCapability" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "providerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
    "statusNote" TEXT,
    "lastTestedAt" DATETIME,
    "lastTestPassed" BOOLEAN,
    "publiclyListed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "GridCapability_key_key" ON "GridCapability"("key");
CREATE INDEX "GridCapability_status_idx" ON "GridCapability"("status");

CREATE TABLE "GridSandboxPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT false,
    "cpuLimit" TEXT,
    "memoryLimitMb" INTEGER,
    "timeoutSec" INTEGER NOT NULL DEFAULT 60,
    "allowedEgress" TEXT NOT NULL DEFAULT '[]',
    "mounts" TEXT NOT NULL DEFAULT '[]',
    "checkedAt" DATETIME,
    "note" TEXT,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "GridSandboxPolicy_name_key" ON "GridSandboxPolicy"("name");

CREATE TABLE "GridSkill" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '0.1.0',
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "specification" TEXT,
    "workspacePath" TEXT,
    "artefactSha256" TEXT,
    "analysisRef" TEXT,
    "testRunRef" TEXT,
    "securityRef" TEXT,
    "reviewedById" TEXT,
    "reviewRef" TEXT,
    "publishedAt" DATETIME,
    "rolledBackTo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "GridSkill_slug_version_key" ON "GridSkill"("slug", "version");
CREATE INDEX "GridSkill_status_idx" ON "GridSkill"("status");

CREATE TABLE "GridIntegration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseUrl" TEXT,
    "allowedOperations" TEXT NOT NULL DEFAULT '[]',
    "credentialRef" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "lastTestPassedAt" DATETIME,
    "lastTestError" TEXT,
    "lastTestedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "GridIntegration_slug_key" ON "GridIntegration"("slug");
CREATE INDEX "GridIntegration_kind_idx" ON "GridIntegration"("kind");
