-- Add first-party Community and Website Comment domains. Existing rows and IDs
-- remain untouched; UMC Conversation/Message and SocialMessage stay distinct.
CREATE TABLE `CommunityGroup` (
  `id` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `description` VARCHAR(2000) NOT NULL DEFAULT '',
  `visibility` VARCHAR(191) NOT NULL DEFAULT 'public',
  `discoverable` BOOLEAN NOT NULL DEFAULT true,
  `joinPolicy` VARCHAR(191) NOT NULL DEFAULT 'open',
  `postsModerated` BOOLEAN NOT NULL DEFAULT false,
  `status` VARCHAR(191) NOT NULL DEFAULT 'active',
  `ownerId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CommunityGroup_slug_key` (`slug`),
  INDEX `CommunityGroup_visibility_status_discoverable_idx` (`visibility`, `status`, `discoverable`),
  INDEX `CommunityGroup_ownerId_status_idx` (`ownerId`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityMembership` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `role` VARCHAR(191) NOT NULL DEFAULT 'member',
  `status` VARCHAR(191) NOT NULL DEFAULT 'active',
  `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CommunityMembership_groupId_userId_key` (`groupId`, `userId`),
  INDEX `CommunityMembership_userId_status_idx` (`userId`, `status`),
  INDEX `CommunityMembership_groupId_status_role_idx` (`groupId`, `status`, `role`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityMembership_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `CommunityGroup` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityPost` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NOT NULL,
  `authorId` VARCHAR(191) NOT NULL,
  `body` LONGTEXT NOT NULL,
  `mentions` LONGTEXT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'published',
  `pinnedAt` DATETIME(3) NULL,
  `lockedAt` DATETIME(3) NULL,
  `sharedPostId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `CommunityPost_groupId_status_pinnedAt_createdAt_idx` (`groupId`, `status`, `pinnedAt`, `createdAt`),
  INDEX `CommunityPost_authorId_createdAt_idx` (`authorId`, `createdAt`),
  INDEX `CommunityPost_sharedPostId_idx` (`sharedPostId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityPost_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `CommunityGroup` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityComment` (
  `id` VARCHAR(191) NOT NULL,
  `postId` VARCHAR(191) NOT NULL,
  `authorId` VARCHAR(191) NOT NULL,
  `parentId` VARCHAR(191) NULL,
  `body` LONGTEXT NOT NULL,
  `mentions` LONGTEXT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'published',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `CommunityComment_postId_status_createdAt_idx` (`postId`, `status`, `createdAt`),
  INDEX `CommunityComment_parentId_createdAt_idx` (`parentId`, `createdAt`),
  INDEX `CommunityComment_authorId_createdAt_idx` (`authorId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityComment_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CommunityComment_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `CommunityComment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityAttachment` (
  `id` VARCHAR(191) NOT NULL,
  `postId` VARCHAR(191) NOT NULL,
  `uploaderId` VARCHAR(191) NOT NULL,
  `storageKey` VARCHAR(191) NOT NULL,
  `filename` VARCHAR(191) NOT NULL,
  `mimeType` VARCHAR(191) NOT NULL,
  `size` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityAttachment_storageKey_key` (`storageKey`),
  INDEX `CommunityAttachment_postId_createdAt_idx` (`postId`, `createdAt`),
  INDEX `CommunityAttachment_uploaderId_createdAt_idx` (`uploaderId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityAttachment_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityPoll` (
  `id` VARCHAR(191) NOT NULL,
  `postId` VARCHAR(191) NOT NULL,
  `question` VARCHAR(191) NOT NULL,
  `endsAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityPoll_postId_key` (`postId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityPoll_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityPollOption` (
  `id` VARCHAR(191) NOT NULL,
  `pollId` VARCHAR(191) NOT NULL,
  `text` VARCHAR(191) NOT NULL,
  `position` INTEGER NOT NULL DEFAULT 0,
  INDEX `CommunityPollOption_pollId_position_idx` (`pollId`, `position`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityPollOption_pollId_fkey` FOREIGN KEY (`pollId`) REFERENCES `CommunityPoll` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityPollVote` (
  `id` VARCHAR(191) NOT NULL,
  `pollId` VARCHAR(191) NOT NULL,
  `optionId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityPollVote_pollId_userId_key` (`pollId`, `userId`),
  INDEX `CommunityPollVote_optionId_idx` (`optionId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityPollVote_pollId_fkey` FOREIGN KEY (`pollId`) REFERENCES `CommunityPoll` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CommunityPollVote_optionId_fkey` FOREIGN KEY (`optionId`) REFERENCES `CommunityPollOption` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityReaction` (
  `id` VARCHAR(191) NOT NULL,
  `postId` VARCHAR(191) NULL,
  `commentId` VARCHAR(191) NULL,
  `userId` VARCHAR(191) NOT NULL,
  `emoji` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityReaction_postId_userId_key` (`postId`, `userId`),
  UNIQUE INDEX `CommunityReaction_commentId_userId_key` (`commentId`, `userId`),
  INDEX `CommunityReaction_postId_emoji_idx` (`postId`, `emoji`),
  INDEX `CommunityReaction_commentId_emoji_idx` (`commentId`, `emoji`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityReaction_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CommunityReaction_commentId_fkey` FOREIGN KEY (`commentId`) REFERENCES `CommunityComment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityBookmark` (
  `id` VARCHAR(191) NOT NULL,
  `postId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityBookmark_postId_userId_key` (`postId`, `userId`),
  INDEX `CommunityBookmark_userId_createdAt_idx` (`userId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityBookmark_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityReport` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NULL,
  `postId` VARCHAR(191) NULL,
  `commentId` VARCHAR(191) NULL,
  `targetUserId` VARCHAR(191) NULL,
  `reporterId` VARCHAR(191) NOT NULL,
  `reason` VARCHAR(191) NOT NULL,
  `details` TEXT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'open',
  `reviewedById` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `CommunityReport_status_createdAt_idx` (`status`, `createdAt`),
  INDEX `CommunityReport_groupId_status_idx` (`groupId`, `status`),
  INDEX `CommunityReport_reporterId_createdAt_idx` (`reporterId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityReport_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `CommunityGroup` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CommunityReport_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `CommunityPost` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CommunityReport_commentId_fkey` FOREIGN KEY (`commentId`) REFERENCES `CommunityComment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityBlock` (
  `id` VARCHAR(191) NOT NULL,
  `blockerId` VARCHAR(191) NOT NULL,
  `blockedId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CommunityBlock_blockerId_blockedId_key` (`blockerId`, `blockedId`),
  INDEX `CommunityBlock_blockedId_createdAt_idx` (`blockedId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityUserSetting` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `profileVisibility` VARCHAR(191) NOT NULL DEFAULT 'members',
  `allowMentions` BOOLEAN NOT NULL DEFAULT true,
  `allowNotifications` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CommunityUserSetting_userId_key` (`userId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CommunityModerationHistory` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NULL,
  `actorId` VARCHAR(191) NULL,
  `action` VARCHAR(191) NOT NULL,
  `targetType` VARCHAR(191) NOT NULL,
  `targetId` VARCHAR(191) NOT NULL,
  `details` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `CommunityModerationHistory_groupId_createdAt_idx` (`groupId`, `createdAt`),
  INDEX `CommunityModerationHistory_targetType_targetId_createdAt_idx` (`targetType`, `targetId`, `createdAt`),
  INDEX `CommunityModerationHistory_actorId_createdAt_idx` (`actorId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CommunityModerationHistory_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `CommunityGroup` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ContentRateLimitBucket` (
  `id` VARCHAR(191) NOT NULL,
  `scope` VARCHAR(191) NOT NULL,
  `keyHash` VARCHAR(191) NOT NULL,
  `count` INTEGER NOT NULL DEFAULT 0,
  `resetAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `ContentRateLimitBucket_scope_keyHash_key` (`scope`, `keyHash`),
  INDEX `ContentRateLimitBucket_resetAt_idx` (`resetAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WebsiteComment` (
  `id` VARCHAR(191) NOT NULL,
  `contentType` VARCHAR(191) NOT NULL,
  `contentId` VARCHAR(191) NOT NULL,
  `targetSlug` VARCHAR(191) NOT NULL,
  `parentId` VARCHAR(191) NULL,
  `authorId` VARCHAR(191) NULL,
  `guestName` VARCHAR(191) NULL,
  `guestEmail` VARCHAR(254) NULL,
  `body` LONGTEXT NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
  `ipHash` VARCHAR(191) NULL,
  `approvedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `WebsiteComment_contentType_contentId_status_createdAt_idx` (`contentType`, `contentId`, `status`, `createdAt`),
  INDEX `WebsiteComment_parentId_status_createdAt_idx` (`parentId`, `status`, `createdAt`),
  INDEX `WebsiteComment_authorId_createdAt_idx` (`authorId`, `createdAt`),
  INDEX `WebsiteComment_ipHash_createdAt_idx` (`ipHash`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `WebsiteComment_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `WebsiteComment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WebsiteCommentReport` (
  `id` VARCHAR(191) NOT NULL,
  `commentId` VARCHAR(191) NOT NULL,
  `reporterId` VARCHAR(191) NOT NULL,
  `reason` VARCHAR(191) NOT NULL,
  `details` TEXT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'open',
  `reviewedById` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `WebsiteCommentReport_commentId_reporterId_key` (`commentId`, `reporterId`),
  INDEX `WebsiteCommentReport_status_createdAt_idx` (`status`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `WebsiteCommentReport_commentId_fkey` FOREIGN KEY (`commentId`) REFERENCES `WebsiteComment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WebsiteCommentAudit` (
  `id` VARCHAR(191) NOT NULL,
  `commentId` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191) NULL,
  `action` VARCHAR(191) NOT NULL,
  `details` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `WebsiteCommentAudit_commentId_createdAt_idx` (`commentId`, `createdAt`),
  INDEX `WebsiteCommentAudit_actorId_createdAt_idx` (`actorId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `SocialConversation`
  ADD COLUMN `kind` VARCHAR(191) NOT NULL DEFAULT 'message',
  ADD COLUMN `externalContextId` VARCHAR(191) NULL,
  ADD COLUMN `contextUrl` TEXT NULL,
  ADD COLUMN `contextTitle` TEXT NULL,
  ADD COLUMN `syncState` VARCHAR(191) NOT NULL DEFAULT 'webhook',
  ADD COLUMN `lastSyncAt` DATETIME(3) NULL,
  ADD INDEX `SocialConversation_kind_lastMessageAt_idx` (`kind`, `lastMessageAt`),
  ADD INDEX `SocialConversation_externalContextId_idx` (`externalContextId`);
