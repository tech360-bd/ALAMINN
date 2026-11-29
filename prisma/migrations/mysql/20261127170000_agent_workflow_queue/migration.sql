-- Persist background execution claims independently from the workflow draft.
-- Existing tasks are untouched; only new queue rows are processed.
CREATE TABLE `AgentWorkflowJob` (
  `id` VARCHAR(191) NOT NULL,
  `taskId` VARCHAR(191) NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'queued',
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `maxAttempts` INTEGER NOT NULL DEFAULT 3,
  `requestedProvider` VARCHAR(60) NOT NULL DEFAULT 'auto',
  `requestedModel` VARCHAR(191) NULL,
  `requestedTier` VARCHAR(20) NOT NULL DEFAULT 'flagship',
  `leaseToken` VARCHAR(191) NULL,
  `leaseUntil` DATETIME(3) NULL,
  `providerStartedAt` DATETIME(3) NULL,
  `errorCode` VARCHAR(60) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  `finishedAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `AgentWorkflowJob_status_createdAt_idx` (`status`, `createdAt`),
  KEY `AgentWorkflowJob_status_leaseUntil_idx` (`status`, `leaseUntil`),
  KEY `AgentWorkflowJob_taskId_createdAt_idx` (`taskId`, `createdAt`),
  CONSTRAINT `AgentWorkflowJob_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `AiTask` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
