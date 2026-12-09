-- Alamin AI Personal Intelligence & Life Operating System (Additive Only)
-- Adds provider-independent structured personal memory, meeting intelligence
-- sessions + speaker segments, closed-loop accountability commitments, and
-- owner-scoped remote MCP client credentials.

CREATE TABLE "PersonalMemoryItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "memoryType" TEXT NOT NULL DEFAULT 'personal_preference',
  "epistemicKind" TEXT NOT NULL DEFAULT 'fact',
  "title" TEXT NOT NULL,
  "contentEncrypted" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL DEFAULT 'user_explicit',
  "sourceRef" TEXT,
  "confidence" REAL NOT NULL DEFAULT 1.0,
  "verifiedByUser" BOOLEAN NOT NULL DEFAULT false,
  "lastVerifiedAt" DATETIME,
  "accessScope" TEXT NOT NULL DEFAULT 'owner_only',
  "relatedProjectId" TEXT,
  "relatedContactId" TEXT,
  "relatedMeetingId" TEXT,
  "retentionPolicy" TEXT NOT NULL DEFAULT 'indefinite',
  "expiresAt" DATETIME,
  "status" TEXT NOT NULL DEFAULT 'active',
  "correctionHistory" TEXT NOT NULL DEFAULT '[]',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "PersonalMemoryItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PersonalMemoryItem_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PersonalMemoryItem_userId_status_memoryType_updatedAt_idx" ON "PersonalMemoryItem" ("userId", "status", "memoryType", "updatedAt");
CREATE INDEX "PersonalMemoryItem_userId_epistemicKind_verifiedByUser_idx" ON "PersonalMemoryItem" ("userId", "epistemicKind", "verifiedByUser");
CREATE INDEX "PersonalMemoryItem_agentIdentityId_idx" ON "PersonalMemoryItem" ("agentIdentityId");

CREATE TABLE "MeetingSession" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Untitled Meeting',
  "captureSource" TEXT NOT NULL DEFAULT 'web_browser',
  "languageHint" TEXT NOT NULL DEFAULT 'bn-en',
  "consentVerified" BOOLEAN NOT NULL DEFAULT false,
  "consentNote" TEXT NOT NULL DEFAULT '',
  "consentRecordedAt" DATETIME,
  "status" TEXT NOT NULL DEFAULT 'awaiting_consent',
  "startedAt" DATETIME,
  "stoppedAt" DATETIME,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  "audioRetained" BOOLEAN NOT NULL DEFAULT false,
  "retentionPolicy" TEXT NOT NULL DEFAULT 'transcript_only_90d',
  "expiresAt" DATETIME,
  "accessScope" TEXT NOT NULL DEFAULT 'owner_only',
  "summaryEncrypted" TEXT,
  "extractedTopics" TEXT NOT NULL DEFAULT '[]',
  "extractedDecisions" TEXT NOT NULL DEFAULT '[]',
  "extractedRisks" TEXT NOT NULL DEFAULT '[]',
  "extractedQuestions" TEXT NOT NULL DEFAULT '[]',
  "linkedProjectId" TEXT,
  "linkedContactId" TEXT,
  "linkedOrgId" TEXT,
  "providerSharingLog" TEXT NOT NULL DEFAULT '[]',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "MeetingSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MeetingSession_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "MeetingSession_userId_status_createdAt_idx" ON "MeetingSession" ("userId", "status", "createdAt");
CREATE INDEX "MeetingSession_agentIdentityId_idx" ON "MeetingSession" ("agentIdentityId");

CREATE TABLE "MeetingSegment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "meetingId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "speakerLabel" TEXT NOT NULL DEFAULT 'Speaker 1',
  "language" TEXT NOT NULL DEFAULT 'en',
  "startMs" INTEGER NOT NULL DEFAULT 0,
  "endMs" INTEGER NOT NULL DEFAULT 0,
  "text" TEXT NOT NULL,
  "confidence" REAL NOT NULL DEFAULT 0.9,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MeetingSegment_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "MeetingSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MeetingSegment_meetingId_sequence_key" ON "MeetingSegment" ("meetingId", "sequence");
CREATE INDEX "MeetingSegment_meetingId_startMs_idx" ON "MeetingSegment" ("meetingId", "startMs");

CREATE TABLE "AccountabilityCommitment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "stage" TEXT NOT NULL DEFAULT 'captured',
  "ambiguityNote" TEXT,
  "requiresConfirmation" BOOLEAN NOT NULL DEFAULT false,
  "confirmedAt" DATETIME,
  "confirmedById" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "dueAt" DATETIME,
  "snoozedUntil" DATETIME,
  "reminderAt" DATETIME,
  "lastRemindedAt" DATETIME,
  "reminderCount" INTEGER NOT NULL DEFAULT 0,
  "waitingOnLabel" TEXT,
  "delegatedToContactId" TEXT,
  "linkedTaskId" TEXT,
  "linkedProjectId" TEXT,
  "linkedContactId" TEXT,
  "meetingId" TEXT,
  "sourceType" TEXT NOT NULL DEFAULT 'manual',
  "sourceSegmentIds" TEXT NOT NULL DEFAULT '[]',
  "sourceExcerpt" TEXT,
  "completionEvidence" TEXT,
  "completedAt" DATETIME,
  "completedById" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "AccountabilityCommitment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccountabilityCommitment_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccountabilityCommitment_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "MeetingSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AccountabilityCommitment_userId_stage_dueAt_idx" ON "AccountabilityCommitment" ("userId", "stage", "dueAt");
CREATE INDEX "AccountabilityCommitment_meetingId_idx" ON "AccountabilityCommitment" ("meetingId");
CREATE INDEX "AccountabilityCommitment_agentIdentityId_idx" ON "AccountabilityCommitment" ("agentIdentityId");

CREATE TABLE "McpClientCredential" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "clientType" TEXT NOT NULL DEFAULT 'laptop',
  "tokenPrefix" TEXT NOT NULL,
  "hashedSecret" TEXT NOT NULL,
  "scopes" TEXT NOT NULL DEFAULT '[]',
  "allowedResources" TEXT NOT NULL DEFAULT '{}',
  "rateLimitPerMin" INTEGER NOT NULL DEFAULT 60,
  "status" TEXT NOT NULL DEFAULT 'active',
  "lastUsedAt" DATETIME,
  "expiresAt" DATETIME,
  "revokedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "McpClientCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "McpClientCredential_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "McpClientCredential_hashedSecret_key" ON "McpClientCredential" ("hashedSecret");
CREATE INDEX "McpClientCredential_userId_status_idx" ON "McpClientCredential" ("userId", "status");
CREATE INDEX "McpClientCredential_agentIdentityId_idx" ON "McpClientCredential" ("agentIdentityId");
