-- Persist owner-scoped reference documents for canonical Agent retrieval.
-- Existing shared KnowledgeChunk data and user-curated memories remain unchanged.
CREATE TABLE `AgentKnowledgeDocument` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `agentIdentityId` VARCHAR(191) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `sourceLabel` VARCHAR(120) NOT NULL DEFAULT 'User provided',
  `language` VARCHAR(16) NOT NULL DEFAULT 'und',
  `content` LONGTEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `AgentKnowledgeDocument_userId_agentIdentityId_updatedAt_idx` (`userId`, `agentIdentityId`, `updatedAt`),
  KEY `AgentKnowledgeDocument_agentIdentityId_idx` (`agentIdentityId`),
  CONSTRAINT `AgentKnowledgeDocument_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AgentKnowledgeDocument_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
