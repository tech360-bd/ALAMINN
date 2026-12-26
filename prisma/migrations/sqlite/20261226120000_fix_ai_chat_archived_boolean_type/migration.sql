-- Fix the one structural drift between the SQLite migrations and
-- prisma/schema.prisma: AiChatConversation.archived was created as
-- INTEGER in 20261124000000_inbox_cms_chat, while the schema (and every
-- other Boolean column, and the MySQL migration) uses BOOLEAN.
-- SQLite cannot ALTER a column type, so redefine the table following the
-- established RedefineTables pattern in
-- 20261102000000_integrated_feature_kits. Data is copied verbatim
-- (0/1 values are valid BOOLEAN storage in SQLite). The MySQL schema
-- already declares the column BOOLEAN, so no MySQL migration is needed.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AiChatConversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New conversation',
    "provider" TEXT NOT NULL DEFAULT 'auto',
    "model" TEXT NOT NULL DEFAULT '',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "agentIdentityId" TEXT REFERENCES "AgentIdentity"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "capability" TEXT NOT NULL DEFAULT 'general'
);
INSERT INTO "new_AiChatConversation" ("id", "userId", "title", "provider", "model", "archived", "createdAt", "updatedAt", "agentIdentityId", "capability")
SELECT "id", "userId", "title", "provider", "model", "archived", "createdAt", "updatedAt", "agentIdentityId", "capability" FROM "AiChatConversation";
DROP TABLE "AiChatConversation";
ALTER TABLE "new_AiChatConversation" RENAME TO "AiChatConversation";
CREATE INDEX "AiChatConversation_userId_updatedAt_idx" ON "AiChatConversation"("userId", "updatedAt");
CREATE INDEX "AiChatConversation_agentIdentityId_idx" ON "AiChatConversation"("agentIdentityId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
