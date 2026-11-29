-- Persist owner-scoped reference documents for canonical Agent retrieval.
-- Documents are separate from user-curated memories and existing global KnowledgeChunk data.
CREATE TABLE "AgentKnowledgeDocument" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "sourceLabel" TEXT NOT NULL DEFAULT 'User provided',
  "language" TEXT NOT NULL DEFAULT 'und',
  "content" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "AgentKnowledgeDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentKnowledgeDocument_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentKnowledgeDocument_userId_agentIdentityId_updatedAt_idx" ON "AgentKnowledgeDocument"("userId", "agentIdentityId", "updatedAt");
CREATE INDEX "AgentKnowledgeDocument_agentIdentityId_idx" ON "AgentKnowledgeDocument"("agentIdentityId");
