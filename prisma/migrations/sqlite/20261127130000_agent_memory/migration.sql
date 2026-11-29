-- Add bounded, explicitly user-curated memory for the canonical Agent.
-- Existing users, conversations, and messages are untouched.
CREATE TABLE "AgentMemoryRecord" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "agentIdentityId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'user',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "AgentMemoryRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentMemoryRecord_agentIdentityId_fkey" FOREIGN KEY ("agentIdentityId") REFERENCES "AgentIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentMemoryRecord_userId_agentIdentityId_updatedAt_idx" ON "AgentMemoryRecord"("userId", "agentIdentityId", "updatedAt");
CREATE INDEX "AgentMemoryRecord_agentIdentityId_idx" ON "AgentMemoryRecord"("agentIdentityId");
