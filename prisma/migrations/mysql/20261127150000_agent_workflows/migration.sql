-- Link governed AI workflow drafts to the canonical Agent identity and owned chat.
-- Nullable links preserve all historical AiTask rows; existing approval records remain unchanged.
ALTER TABLE `AiTask`
  ADD COLUMN `agentIdentityId` VARCHAR(191) NULL,
  ADD COLUMN `capability` VARCHAR(30) NOT NULL DEFAULT 'general',
  ADD COLUMN `conversationId` VARCHAR(191) NULL,
  ADD KEY `AiTask_agentIdentityId_idx` (`agentIdentityId`),
  ADD KEY `AiTask_conversationId_idx` (`conversationId`),
  ADD CONSTRAINT `AiTask_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `AiTask_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `AiChatConversation` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
