-- Canonical Agent identity and durable chat-turn ledger.
-- Additive only: existing conversation/message IDs and content are unchanged.
-- Legacy conversations/messages remain unlinked until a future authorized write.
CREATE TABLE `AgentIdentity` (
 `id` VARCHAR(191) NOT NULL,
 `slug` VARCHAR(191) NOT NULL,
 `displayName` VARCHAR(191) NOT NULL,
 `status` VARCHAR(191) NOT NULL DEFAULT 'active',
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `AgentIdentity_slug_key` (`slug`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `AiChatConversation`
 ADD COLUMN `agentIdentityId` VARCHAR(191) NULL,
 ADD COLUMN `capability` VARCHAR(30) NOT NULL DEFAULT 'general';
CREATE INDEX `AiChatConversation_agentIdentityId_idx` ON `AiChatConversation` (`agentIdentityId`);
ALTER TABLE `AiChatConversation`
 ADD CONSTRAINT `AiChatConversation_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `AgentExecution` (
 `id` VARCHAR(191) NOT NULL,
 `userId` VARCHAR(191) NOT NULL,
 `conversationId` VARCHAR(191) NOT NULL,
 `agentIdentityId` VARCHAR(191) NOT NULL,
 `capability` VARCHAR(30) NOT NULL,
 `idempotencyKey` VARCHAR(128) NOT NULL,
 `requestHash` CHAR(64) NOT NULL,
 `status` VARCHAR(30) NOT NULL DEFAULT 'accepted',
 `requestedProvider` VARCHAR(60) NOT NULL DEFAULT 'auto',
 `requestedModel` VARCHAR(191) NULL,
 `providerUsed` VARCHAR(191) NULL,
 `modelUsed` VARCHAR(191) NULL,
 `errorCode` VARCHAR(60) NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 `updatedAt` DATETIME(3) NOT NULL,
 `finishedAt` DATETIME(3) NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `AgentExecution_userId_idempotencyKey_key` (`userId`, `idempotencyKey`),
 KEY `AgentExecution_conversationId_createdAt_idx` (`conversationId`, `createdAt`),
 KEY `AgentExecution_userId_status_createdAt_idx` (`userId`, `status`, `createdAt`),
 KEY `AgentExecution_agentIdentityId_createdAt_idx` (`agentIdentityId`, `createdAt`),
 CONSTRAINT `AgentExecution_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `AiChatConversation` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `AgentExecution_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `AiChatMessage` ADD COLUMN `executionId` VARCHAR(191) NULL;
CREATE INDEX `AiChatMessage_executionId_idx` ON `AiChatMessage` (`executionId`);
ALTER TABLE `AiChatMessage`
 ADD CONSTRAINT `AiChatMessage_executionId_fkey` FOREIGN KEY (`executionId`) REFERENCES `AgentExecution` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
