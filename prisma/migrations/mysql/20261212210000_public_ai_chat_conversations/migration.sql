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
    `lastMessageAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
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
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT `PublicAiChatMessage_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `PublicAiChatConversation` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE INDEX `PublicAiChatMessage_conversationId_createdAt_idx` ON `PublicAiChatMessage`(`conversationId`, `createdAt`);
