-- Canonical Agent identity and durable chat-turn ledger.
-- Additive only: existing conversation/message IDs and content are unchanged.
-- Legacy conversations/messages remain unlinked until a future authorized write.
CREATE TABLE "AgentIdentity" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "slug" TEXT NOT NULL UNIQUE,
 "displayName" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'active',
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" DATETIME NOT NULL
);

ALTER TABLE "AiChatConversation" ADD COLUMN "agentIdentityId" TEXT REFERENCES "AgentIdentity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiChatConversation" ADD COLUMN "capability" TEXT NOT NULL DEFAULT 'general';
CREATE INDEX "AiChatConversation_agentIdentityId_idx" ON "AiChatConversation"("agentIdentityId");

CREATE TABLE "AgentExecution" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "userId" TEXT NOT NULL,
 "conversationId" TEXT NOT NULL,
 "agentIdentityId" TEXT NOT NULL,
 "capability" TEXT NOT NULL,
 "idempotencyKey" TEXT NOT NULL,
 "requestHash" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'accepted',
 "requestedProvider" TEXT NOT NULL DEFAULT 'auto',
 "requestedModel" TEXT,
 "providerUsed" TEXT,
 "modelUsed" TEXT,
 "errorCode" TEXT,
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" DATETIME NOT NULL,
 "finishedAt" DATETIME,
 CONSTRAINT "AgentExecution_userId_idempotencyKey_key" UNIQUE ("userId", "idempotencyKey"),
 CONSTRAINT "AgentExecution_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "AgentExecution_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AgentExecution_conversationId_createdAt_idx" ON "AgentExecution"("conversationId", "createdAt");
CREATE INDEX "AgentExecution_userId_status_createdAt_idx" ON "AgentExecution"("userId", "status", "createdAt");
CREATE INDEX "AgentExecution_agentIdentityId_createdAt_idx" ON "AgentExecution"("agentIdentityId", "createdAt");

ALTER TABLE "AiChatMessage" ADD COLUMN "executionId" TEXT REFERENCES "AgentExecution"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "AiChatMessage_executionId_idx" ON "AiChatMessage"("executionId");
