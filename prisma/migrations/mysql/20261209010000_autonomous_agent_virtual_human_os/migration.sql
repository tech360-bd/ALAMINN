-- Additive migration (MySQL/MariaDB): Knowledge Library, Skill Registry, Central Orchestrator & Voice/Avatar OS

CREATE TABLE `KnowledgeSourceRecord` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `collection` VARCHAR(64) NOT NULL DEFAULT 'private_owner',
    `sourceType` VARCHAR(64) NOT NULL DEFAULT 'markdown',
    `title` VARCHAR(255) NOT NULL,
    `sourceUri` VARCHAR(512) NOT NULL DEFAULT '',
    `sourceOwner` VARCHAR(191) NOT NULL DEFAULT '',
    `license` VARCHAR(128) NOT NULL DEFAULT 'owner-provided',
    `language` VARCHAR(32) NOT NULL DEFAULT 'en',
    `contentHash` VARCHAR(128) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `previousVersionSnap` LONGTEXT NULL,
    `trustLevel` VARCHAR(64) NOT NULL DEFAULT 'owner_verified',
    `confidence` DOUBLE NOT NULL DEFAULT 0.9,
    `accessPolicy` VARCHAR(64) NOT NULL DEFAULT 'owner_only',
    `pipelineStage` VARCHAR(64) NOT NULL DEFAULT 'published',
    `quarantineReason` TEXT NULL,
    `freshnessDays` INTEGER NOT NULL DEFAULT 90,
    `lastVerifiedAt` DATETIME(3) NULL,
    `errorHistory` TEXT NOT NULL,
    `citationMeta` TEXT NOT NULL,
    `rawExcerpt` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `KnowledgeSourceRecord_collection_pipelineStage_updatedAt_idx`(`collection`, `pipelineStage`, `updatedAt`),
    INDEX `KnowledgeSourceRecord_userId_collection_idx`(`userId`, `collection`),
    INDEX `KnowledgeSourceRecord_contentHash_idx`(`contentHash`),
    INDEX `KnowledgeSourceRecord_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `KnowledgeChunkRecord` (
    `id` VARCHAR(191) NOT NULL,
    `sourceId` VARCHAR(191) NOT NULL,
    `chunkIndex` INTEGER NOT NULL,
    `collection` VARCHAR(64) NOT NULL DEFAULT 'private_owner',
    `language` VARCHAR(32) NOT NULL DEFAULT 'en',
    `heading` VARCHAR(255) NOT NULL DEFAULT '',
    `content` LONGTEXT NOT NULL,
    `tokenEstimate` INTEGER NOT NULL DEFAULT 0,
    `embeddingJson` LONGTEXT NOT NULL,
    `citationLabel` VARCHAR(255) NOT NULL DEFAULT '',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `KnowledgeChunkRecord_sourceId_chunkIndex_key`(`sourceId`, `chunkIndex`),
    INDEX `KnowledgeChunkRecord_collection_language_idx`(`collection`, `language`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AgentSkillPackage` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `category` VARCHAR(64) NOT NULL DEFAULT 'research',
    `author` VARCHAR(191) NOT NULL DEFAULT 'ALAMINN Core',
    `sourceUri` VARCHAR(512) NOT NULL DEFAULT 'internal://alaminn',
    `license` VARCHAR(128) NOT NULL DEFAULT 'Proprietary-Internal',
    `version` VARCHAR(64) NOT NULL DEFAULT '1.0.0',
    `checksum` VARCHAR(128) NOT NULL,
    `visibility` VARCHAR(32) NOT NULL DEFAULT 'private',
    `inputSchemaJson` TEXT NOT NULL,
    `outputSchemaJson` TEXT NOT NULL,
    `requiredToolsJson` TEXT NOT NULL,
    `requiredScopesJson` TEXT NOT NULL,
    `executionLimitsJson` TEXT NOT NULL,
    `securityReviewStatus` VARCHAR(64) NOT NULL DEFAULT 'staged_unreviewed',
    `securityNotes` TEXT NOT NULL,
    `testCasesJson` TEXT NOT NULL,
    `approvalStatus` VARCHAR(64) NOT NULL DEFAULT 'draft',
    `previousSnapshotJson` LONGTEXT NULL,
    `approvedById` VARCHAR(191) NULL,
    `approvedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AgentSkillPackage_slug_key`(`slug`),
    INDEX `AgentSkillPackage_approvalStatus_securityReviewStatus_idx`(`approvalStatus`, `securityReviewStatus`),
    INDEX `AgentSkillPackage_category_idx`(`category`),
    INDEX `AgentSkillPackage_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `OrchestrationRun` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `trustBoundary` VARCHAR(64) NOT NULL DEFAULT 'private_owner',
    `workflowTemplate` VARCHAR(128) NOT NULL DEFAULT 'ad_hoc',
    `goalSummary` VARCHAR(512) NOT NULL,
    `selectedSpecialists` TEXT NOT NULL,
    `status` VARCHAR(64) NOT NULL DEFAULT 'running',
    `maxSteps` INTEGER NOT NULL DEFAULT 8,
    `stepsCompleted` INTEGER NOT NULL DEFAULT 0,
    `budgetTokens` INTEGER NOT NULL DEFAULT 16000,
    `tokensUsed` INTEGER NOT NULL DEFAULT 0,
    `estimatedCostUsd` DOUBLE NOT NULL DEFAULT 0,
    `checkpointStateJson` LONGTEXT NOT NULL,
    `safeTimelineJson` LONGTEXT NOT NULL,
    `citationsJson` LONGTEXT NOT NULL,
    `pendingApprovalJson` TEXT NULL,
    `outputSummary` LONGTEXT NOT NULL,
    `errorDetails` TEXT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `OrchestrationRun_userId_status_startedAt_idx`(`userId`, `status`, `startedAt`),
    INDEX `OrchestrationRun_trustBoundary_startedAt_idx`(`trustBoundary`, `startedAt`),
    INDEX `OrchestrationRun_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `VoiceAvatarSession` (
    `id` VARCHAR(191) NOT NULL,
    `agentIdentityId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `trustBoundary` VARCHAR(64) NOT NULL DEFAULT 'public_visitor',
    `visitorIpHash` VARCHAR(128) NULL,
    `transportProvider` VARCHAR(64) NOT NULL DEFAULT 'browser_web_speech',
    `avatarProvider` VARCHAR(64) NOT NULL DEFAULT 'liveavatar_lite_sandbox',
    `mode` VARCHAR(64) NOT NULL DEFAULT 'voice_only',
    `languagePref` VARCHAR(32) NOT NULL DEFAULT 'bn-en',
    `micConsentVerified` BOOLEAN NOT NULL DEFAULT false,
    `consentNote` VARCHAR(512) NOT NULL DEFAULT '',
    `retentionPolicy` VARCHAR(64) NOT NULL DEFAULT 'ephemeral_no_audio',
    `roomName` VARCHAR(191) NULL,
    `sessionTokenDigest` VARCHAR(128) NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'active',
    `providerBlockerNote` TEXT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `endedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `VoiceAvatarSession_trustBoundary_status_expiresAt_idx`(`trustBoundary`, `status`, `expiresAt`),
    INDEX `VoiceAvatarSession_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `VoiceAvatarSession_agentIdentityId_idx`(`agentIdentityId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `KnowledgeSourceRecord` ADD CONSTRAINT `KnowledgeSourceRecord_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `KnowledgeSourceRecord` ADD CONSTRAINT `KnowledgeSourceRecord_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `KnowledgeChunkRecord` ADD CONSTRAINT `KnowledgeChunkRecord_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `KnowledgeSourceRecord`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `AgentSkillPackage` ADD CONSTRAINT `AgentSkillPackage_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `OrchestrationRun` ADD CONSTRAINT `OrchestrationRun_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `OrchestrationRun` ADD CONSTRAINT `OrchestrationRun_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `VoiceAvatarSession` ADD CONSTRAINT `VoiceAvatarSession_agentIdentityId_fkey` FOREIGN KEY (`agentIdentityId`) REFERENCES `AgentIdentity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
