-- Additive governance migration: User session versioning, canonical OutboundEmailJob
-- queue, and Service Review Center (ServiceReview + ServiceReviewEvent).
-- Non-destructive: no existing tables, columns, or rows are dropped or overwritten.

ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" DATETIME;

CREATE TABLE "OutboundEmailJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "idempotencyKey" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "cc" TEXT,
  "bcc" TEXT,
  "subject" TEXT NOT NULL,
  "html" TEXT,
  "text" TEXT,
  "templateKey" TEXT,
  "triggeredBy" TEXT,
  "reason" TEXT,
  "meta" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseOwner" TEXT,
  "leaseExpiresAt" DATETIME,
  "provider" TEXT,
  "providerId" TEXT,
  "error" TEXT,
  "lastAttemptAt" DATETIME,
  "sentAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "OutboundEmailJob_idempotencyKey_key" UNIQUE ("idempotencyKey")
);
CREATE INDEX "OutboundEmailJob_status_nextAttemptAt_idx" ON "OutboundEmailJob"("status", "nextAttemptAt");
CREATE INDEX "OutboundEmailJob_status_leaseExpiresAt_idx" ON "OutboundEmailJob"("status", "leaseExpiresAt");
CREATE INDEX "OutboundEmailJob_createdAt_idx" ON "OutboundEmailJob"("createdAt");

CREATE TABLE "ServiceReview" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "serviceKey" TEXT,
  "serviceName" TEXT NOT NULL,
  "officialWebsite" TEXT NOT NULL,
  "docsUrl" TEXT,
  "providerIdentity" TEXT NOT NULL,
  "providerOwnership" TEXT NOT NULL,
  "isExistingService" BOOLEAN NOT NULL DEFAULT false,
  "category" TEXT NOT NULL DEFAULT 'FREE_OPEN_SOURCE',
  "intendedUse" TEXT NOT NULL,
  "capabilities" TEXT NOT NULL,
  "limitations" TEXT NOT NULL,
  "licenseTerms" TEXT NOT NULL,
  "commercialUseAllowed" BOOLEAN NOT NULL DEFAULT true,
  "pricingSummary" TEXT NOT NULL,
  "usageLimits" TEXT NOT NULL,
  "freeTierRestrictions" TEXT NOT NULL,
  "pricingEvidenceDate" DATETIME,
  "isPricingEstimate" BOOLEAN NOT NULL DEFAULT false,
  "dataProcessed" TEXT NOT NULL,
  "dataLocationResidency" TEXT NOT NULL,
  "subprocessors" TEXT NOT NULL,
  "privacyRetentionTerms" TEXT NOT NULL,
  "securityArchitecture" TEXT NOT NULL,
  "authRequirements" TEXT NOT NULL,
  "webhookApiSecurity" TEXT NOT NULL,
  "technicalCompatibility" TEXT NOT NULL,
  "reliabilityRequirements" TEXT NOT NULL,
  "vendorApprovalRequirements" TEXT NOT NULL,
  "lockInRisk" TEXT NOT NULL DEFAULT 'low',
  "exitMigrationPlan" TEXT NOT NULL,
  "selfHostedAlternatives" TEXT NOT NULL,
  "recommendedDecision" TEXT NOT NULL,
  "missingEvidence" TEXT,
  "evidenceSummary" TEXT NOT NULL,
  "evidenceUrls" TEXT,
  "riskLevel" TEXT NOT NULL DEFAULT 'medium',
  "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING_OWNER_DECISION',
  "lifecycleState" TEXT NOT NULL DEFAULT 'DISCOVERED',
  "requiresOwnerAuthorization" BOOLEAN NOT NULL DEFAULT true,
  "credentialsConfigured" BOOLEAN NOT NULL DEFAULT false,
  "sandboxTestedAt" DATETIME,
  "sandboxTestEvidence" TEXT,
  "productionVerifiedAt" DATETIME,
  "productionVerificationEvidence" TEXT,
  "requestedByUserId" TEXT,
  "requestedByType" TEXT NOT NULL DEFAULT 'human',
  "reviewerUserId" TEXT,
  "reviewDate" DATETIME,
  "approverUserId" TEXT,
  "ownerDecisionByUserId" TEXT,
  "ownerDecisionAt" DATETIME,
  "ownerDecisionNotes" TEXT,
  "nextReviewDueAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "ServiceReview_slug_key" UNIQUE ("slug")
);
CREATE INDEX "ServiceReview_serviceKey_idx" ON "ServiceReview"("serviceKey");
CREATE INDEX "ServiceReview_isExistingService_approvalStatus_idx" ON "ServiceReview"("isExistingService", "approvalStatus");
CREATE INDEX "ServiceReview_lifecycleState_approvalStatus_idx" ON "ServiceReview"("lifecycleState", "approvalStatus");
CREATE INDEX "ServiceReview_category_riskLevel_idx" ON "ServiceReview"("category", "riskLevel");
CREATE INDEX "ServiceReview_nextReviewDueAt_idx" ON "ServiceReview"("nextReviewDueAt");

CREATE TABLE "ServiceReviewEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "serviceReviewId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "actorRole" TEXT,
  "actorType" TEXT NOT NULL DEFAULT 'human',
  "action" TEXT NOT NULL,
  "fromLifecycle" TEXT,
  "toLifecycle" TEXT,
  "fromApprovalStatus" TEXT,
  "toApprovalStatus" TEXT,
  "notes" TEXT,
  "evidenceSnapshot" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceReviewEvent_serviceReviewId_fkey" FOREIGN KEY ("serviceReviewId") REFERENCES "ServiceReview" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ServiceReviewEvent_serviceReviewId_createdAt_idx" ON "ServiceReviewEvent"("serviceReviewId", "createdAt");
CREATE INDEX "ServiceReviewEvent_actorUserId_createdAt_idx" ON "ServiceReviewEvent"("actorUserId", "createdAt");
