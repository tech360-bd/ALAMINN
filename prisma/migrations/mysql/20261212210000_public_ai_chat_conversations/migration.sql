-- Public AI chat server-side conversation persistence (additive).
-- Stores anonymous visitor chat sessions/messages server-side so the client
-- cannot inject fabricated history/roles. Ownership is bound to a hashed
-- session token (httpOnly cookie), not the conversation id.
-- Rollback: DROP TABLE `PublicAiChatMessage`; DROP TABLE `PublicAiChatConversation`;

CREATE TABLE `PublicAiChatConversation` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `channel` VARCHAR(60) NOT NULL DEFAULT 'alamin-ai-public',
    `sessionTokenHash` CHAR(64) NOT NULL,
    `visitorIpHash` CHAR(64) NULL,
    `messageCount` INTEGER NOT NULL DEFAULT 0,
    `lastMessageAt` DATETIME NULL,
    `expiresAt` DATETIME NOT NULL,
    `revokedAt` DATETIME NULL,
    `createdAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updatedAt` DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE UNIQUE INDEX `PublicAiChatConversation_sessionTokenHash_key` ON `PublicAiChatConversation`(`sessionTokenHash`);
CREATE INDEX `PublicAiChatConversation_channel_updatedAt_idx` ON `PublicAiChatConversation`(`channel`, `updatedAt`);
CREATE INDEX `PublicAiChatConversation_expiresAt_idx` ON `PublicAiChatConversation`(`expiresAt`);

CREATE TABLE `PublicAiChatMessage` (
    `id` VARCHAR(191) NOT NULL PRIMARY KEY,
    `conversationId` VARCHAR(191) NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `content` LONGTEXT NOT NULL,
    `provider` VARCHAR(120) NULL,
    `model` VARCHAR(191) NULL,
    `createdAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `PublicAiChatMessage_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `PublicAiChatConversation` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX `PublicAiChatMessage_conversationId_createdAt_idx` ON `PublicAiChatMessage`(`conversationId`, `createdAt`);
