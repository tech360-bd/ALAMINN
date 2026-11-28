-- Add bounded, explicitly user-curated memory for the canonical Agent.
-- Existing users, conversations, and messages are untouched.
CREATE TABLE `AgentMemoryRecord` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `agentIdentityId` VARCHAR(191) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `content` LONGTEXT NOT NULL,
  `source` VARCHAR(40) NOT NULL DEFAULT 'user',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `AgentMemoryRecord_userId_agentIdentityId_updatedAt_idx` (`userId`, `agentIdentityId`, `updatedAt`),
  KEY `AgentMemoryRecord_agentIdentityId_idx` (`agentIdentityId`),
  CONSTRAINT `AgentMemoryRecord_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AgentMemoryRecord_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
