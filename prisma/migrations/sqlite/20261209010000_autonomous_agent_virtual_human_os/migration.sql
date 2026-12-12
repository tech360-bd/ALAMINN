-- Additive migration: Knowledge Library, Skill Registry, Central Orchestrator & Voice/Avatar OS

CREATE TABLE IF NOT EXISTS "KnowledgeSourceRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "agentIdentityId" TEXT NOT NULL,
    "collection" TEXT NOT NULL DEFAULT 'private_owner',
    "sourceType" TEXT NOT NULL DEFAULT 'markdown',
    "title" TEXT NOT NULL,
    "sourceUri" TEXT NOT NULL DEFAULT '',
    "sourceOwner" TEXT NOT NULL DEFAULT '',
    "license" TEXT NOT NULL DEFAULT 'owner-provided',
    "language" TEXT NOT NULL DEFAULT 'en',
    "contentHash" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "previousVersionSnap" TEXT,
    "trustLevel" TEXT NOT NULL DEFAULT 'owner_verified',
    "confidence" REAL NOT NULL DEFAULT 0.9,
    "accessPolicy" TEXT NOT NULL DEFAULT 'owner_only',
    "pipelineStage" TEXT NOT NULL DEFAULT 'published',
    "quarantineReason" TEXT,
    "freshnessDays" INTEGER NOT NULL DEFAULT 90,
    "lastVerifiedAt" DATETIME,
    "errorHistory" TEXT NOT NULL DEFAULT '[]',
    "citationMeta" TEXT NOT NULL DEFAULT '{}',
    "rawExcerpt" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeSourceRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeSourceRecord_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "KnowledgeSourceRecord_collection_pipelineStage_updatedAt_idx" ON "KnowledgeSourceRecord"("collection", "pipelineStage", "updatedAt");
CREATE INDEX IF NOT EXISTS "KnowledgeSourceRecord_userId_collection_idx" ON "KnowledgeSourceRecord"("userId", "collection");
CREATE INDEX IF NOT EXISTS "KnowledgeSourceRecord_contentHash_idx" ON "KnowledgeSourceRecord"("contentHash");
CREATE INDEX IF NOT EXISTS "KnowledgeSourceRecord_agentIdentityId_idx" ON "KnowledgeSourceRecord"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "KnowledgeChunkRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "collection" TEXT NOT NULL DEFAULT 'private_owner',
    "language" TEXT NOT NULL DEFAULT 'en',
    "heading" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "tokenEstimate" INTEGER NOT NULL DEFAULT 0,
    "embeddingJson" TEXT NOT NULL DEFAULT '[]',
    "citationLabel" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeChunkRecord_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "KnowledgeSourceRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeChunkRecord_sourceId_chunkIndex_key" ON "KnowledgeChunkRecord"("sourceId", "chunkIndex");
CREATE INDEX IF NOT EXISTS "KnowledgeChunkRecord_collection_language_idx" ON "KnowledgeChunkRecord"("collection", "language");

CREATE TABLE IF NOT EXISTS "AgentSkillPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "agentIdentityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'research',
    "author" TEXT NOT NULL DEFAULT 'ALAMINN Core',
    "sourceUri" TEXT NOT NULL DEFAULT 'internal://alaminn',
    "license" TEXT NOT NULL DEFAULT 'Proprietary-Internal',
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "checksum" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "inputSchemaJson" TEXT NOT NULL DEFAULT '{}',
    "outputSchemaJson" TEXT NOT NULL DEFAULT '{}',
    "requiredToolsJson" TEXT NOT NULL DEFAULT '[]',
    "requiredScopesJson" TEXT NOT NULL DEFAULT '[]',
    "executionLimitsJson" TEXT NOT NULL DEFAULT '{}',
    "securityReviewStatus" TEXT NOT NULL DEFAULT 'staged_unreviewed',
    "securityNotes" TEXT NOT NULL DEFAULT '',
    "testCasesJson" TEXT NOT NULL DEFAULT '[]',
    "approvalStatus" TEXT NOT NULL DEFAULT 'draft',
    "previousSnapshotJson" TEXT,
    "approvedById" TEXT,
    "approvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AgentSkillPackage_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AgentSkillPackage_slug_key" ON "AgentSkillPackage"("slug");
CREATE INDEX IF NOT EXISTS "AgentSkillPackage_approvalStatus_securityReviewStatus_idx" ON "AgentSkillPackage"("approvalStatus", "securityReviewStatus");
CREATE INDEX IF NOT EXISTS "AgentSkillPackage_category_idx" ON "AgentSkillPackage"("category");
CREATE INDEX IF NOT EXISTS "AgentSkillPackage_agentIdentityId_idx" ON "AgentSkillPackage"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "OrchestrationRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "agentIdentityId" TEXT NOT NULL,
    "trustBoundary" TEXT NOT NULL DEFAULT 'private_owner',
    "workflowTemplate" TEXT NOT NULL DEFAULT 'ad_hoc',
    "goalSummary" TEXT NOT NULL,
    "selectedSpecialists" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'running',
    "maxSteps" INTEGER NOT NULL DEFAULT 8,
    "stepsCompleted" INTEGER NOT NULL DEFAULT 0,
    "budgetTokens" INTEGER NOT NULL DEFAULT 16000,
    "tokensUsed" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" REAL NOT NULL DEFAULT 0,
    "checkpointStateJson" TEXT NOT NULL DEFAULT '{}',
    "safeTimelineJson" TEXT NOT NULL DEFAULT '[]',
    "citationsJson" TEXT NOT NULL DEFAULT '[]',
    "pendingApprovalJson" TEXT,
    "outputSummary" TEXT NOT NULL DEFAULT '',
    "errorDetails" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrchestrationRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "OrchestrationRun_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "OrchestrationRun_userId_status_startedAt_idx" ON "OrchestrationRun"("userId", "status", "startedAt");
CREATE INDEX IF NOT EXISTS "OrchestrationRun_trustBoundary_startedAt_idx" ON "OrchestrationRun"("trustBoundary", "startedAt");
CREATE INDEX IF NOT EXISTS "OrchestrationRun_agentIdentityId_idx" ON "OrchestrationRun"("agentIdentityId");

CREATE TABLE IF NOT EXISTS "VoiceAvatarSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agentIdentityId" TEXT NOT NULL,
    "userId" TEXT,
    "trustBoundary" TEXT NOT NULL DEFAULT 'public_visitor',
    "visitorIpHash" TEXT,
    "transportProvider" TEXT NOT NULL DEFAULT 'browser_web_speech',
    "avatarProvider" TEXT NOT NULL DEFAULT 'liveavatar_lite_sandbox',
    "mode" TEXT NOT NULL DEFAULT 'voice_only',
    "languagePref" TEXT NOT NULL DEFAULT 'bn-en',
    "micConsentVerified" BOOLEAN NOT NULL DEFAULT false,
    "consentNote" TEXT NOT NULL DEFAULT '',
    "retentionPolicy" TEXT NOT NULL DEFAULT 'ephemeral_no_audio',
    "roomName" TEXT,
    "sessionTokenDigest" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "providerBlockerNote" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VoiceAvatarSession_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "VoiceAvatarSession_trustBoundary_status_expiresAt_idx" ON "VoiceAvatarSession"("trustBoundary", "status", "expiresAt");
CREATE INDEX IF NOT EXISTS "VoiceAvatarSession_userId_createdAt_idx" ON "VoiceAvatarSession"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "VoiceAvatarSession_agentIdentityId_idx" ON "VoiceAvatarSession"("agentIdentityId");
