-- Public AI chat server-side conversation persistence (additive).
-- Stores anonymous visitor chat sessions/messages server-side so the client
-- cannot inject fabricated history/roles. Ownership is bound to a hashed
-- session token (httpOnly cookie), not the conversation id.
-- Rollback: DROP TABLE "PublicAiChatMessage"; DROP TABLE "PublicAiChatConversation";

CREATE TABLE "PublicAiChatConversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL DEFAULT 'alamin-ai-public',
    "sessionTokenHash" TEXT NOT NULL,
    "visitorIpHash" TEXT,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" DATETIME,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "PublicAiChatConversation_sessionTokenHash_key" ON "PublicAiChatConversation"("sessionTokenHash");
CREATE INDEX "PublicAiChatConversation_channel_updatedAt_idx" ON "PublicAiChatConversation"("channel", "updatedAt");
CREATE INDEX "PublicAiChatConversation_expiresAt_idx" ON "PublicAiChatConversation"("expiresAt");

CREATE TABLE "PublicAiChatMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PublicAiChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "PublicAiChatConversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PublicAiChatMessage_conversationId_createdAt_idx" ON "PublicAiChatMessage"("conversationId", "createdAt");
