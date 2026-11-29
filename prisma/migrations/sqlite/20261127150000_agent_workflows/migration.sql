-- Link governed AI workflow drafts to the canonical Agent identity and owned chat.
-- Nullable links preserve all historical AiTask rows; existing approval records remain unchanged.
ALTER TABLE "AiTask" ADD COLUMN "agentIdentityId" TEXT REFERENCES "AgentIdentity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiTask" ADD COLUMN "capability" TEXT NOT NULL DEFAULT 'general';
ALTER TABLE "AiTask" ADD COLUMN "conversationId" TEXT REFERENCES "AiChatConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "AiTask_agentIdentityId_idx" ON "AiTask"("agentIdentityId");
CREATE INDEX "AiTask_conversationId_idx" ON "AiTask"("conversationId");
