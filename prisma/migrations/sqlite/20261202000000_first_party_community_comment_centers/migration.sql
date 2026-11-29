-- Add first-party Community and Website Comment domains. UMC Conversation/Message
-- and existing Article/CmsEntry/Social tables are preserved; no rows are converted.
CREATE TABLE "CommunityGroup" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "visibility" TEXT NOT NULL DEFAULT 'public',
  "discoverable" BOOLEAN NOT NULL DEFAULT true,
  "joinPolicy" TEXT NOT NULL DEFAULT 'open',
  "postsModerated" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'active',
  "ownerId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityGroup_slug_key" UNIQUE ("slug")
);
CREATE INDEX "CommunityGroup_visibility_status_discoverable_idx" ON "CommunityGroup"("visibility", "status", "discoverable");
CREATE INDEX "CommunityGroup_ownerId_status_idx" ON "CommunityGroup"("ownerId", "status");

CREATE TABLE "CommunityMembership" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "groupId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "status" TEXT NOT NULL DEFAULT 'active',
  "joinedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityMembership_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CommunityGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityMembership_groupId_userId_key" UNIQUE ("groupId", "userId")
);
CREATE INDEX "CommunityMembership_userId_status_idx" ON "CommunityMembership"("userId", "status");
CREATE INDEX "CommunityMembership_groupId_status_role_idx" ON "CommunityMembership"("groupId", "status", "role");

CREATE TABLE "CommunityPost" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "groupId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "mentions" TEXT,
  "status" TEXT NOT NULL DEFAULT 'published',
  "pinnedAt" DATETIME,
  "lockedAt" DATETIME,
  "sharedPostId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityPost_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CommunityGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityPost_groupId_status_pinnedAt_createdAt_idx" ON "CommunityPost"("groupId", "status", "pinnedAt", "createdAt");
CREATE INDEX "CommunityPost_authorId_createdAt_idx" ON "CommunityPost"("authorId", "createdAt");
CREATE INDEX "CommunityPost_sharedPostId_idx" ON "CommunityPost"("sharedPostId");

CREATE TABLE "CommunityComment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "postId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "parentId" TEXT,
  "body" TEXT NOT NULL,
  "mentions" TEXT,
  "status" TEXT NOT NULL DEFAULT 'published',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityComment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CommunityComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityComment_postId_status_createdAt_idx" ON "CommunityComment"("postId", "status", "createdAt");
CREATE INDEX "CommunityComment_parentId_createdAt_idx" ON "CommunityComment"("parentId", "createdAt");
CREATE INDEX "CommunityComment_authorId_createdAt_idx" ON "CommunityComment"("authorId", "createdAt");

CREATE TABLE "CommunityAttachment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "postId" TEXT NOT NULL,
  "uploaderId" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityAttachment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityAttachment_storageKey_key" UNIQUE ("storageKey")
);
CREATE INDEX "CommunityAttachment_postId_createdAt_idx" ON "CommunityAttachment"("postId", "createdAt");
CREATE INDEX "CommunityAttachment_uploaderId_createdAt_idx" ON "CommunityAttachment"("uploaderId", "createdAt");

CREATE TABLE "CommunityPoll" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "postId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "endsAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityPoll_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityPoll_postId_key" UNIQUE ("postId")
);

CREATE TABLE "CommunityPollOption" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "pollId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CommunityPollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CommunityPoll" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityPollOption_pollId_position_idx" ON "CommunityPollOption"("pollId", "position");

CREATE TABLE "CommunityPollVote" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "pollId" TEXT NOT NULL,
  "optionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CommunityPoll" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityPollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CommunityPollOption" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityPollVote_pollId_userId_key" UNIQUE ("pollId", "userId")
);
CREATE INDEX "CommunityPollVote_optionId_idx" ON "CommunityPollVote"("optionId");

CREATE TABLE "CommunityReaction" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "postId" TEXT,
  "commentId" TEXT,
  "userId" TEXT NOT NULL,
  "emoji" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityReaction_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityReaction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CommunityComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityReaction_postId_userId_key" UNIQUE ("postId", "userId"),
  CONSTRAINT "CommunityReaction_commentId_userId_key" UNIQUE ("commentId", "userId")
);
CREATE INDEX "CommunityReaction_postId_emoji_idx" ON "CommunityReaction"("postId", "emoji");
CREATE INDEX "CommunityReaction_commentId_emoji_idx" ON "CommunityReaction"("commentId", "emoji");

CREATE TABLE "CommunityBookmark" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "postId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityBookmark_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityBookmark_postId_userId_key" UNIQUE ("postId", "userId")
);
CREATE INDEX "CommunityBookmark_userId_createdAt_idx" ON "CommunityBookmark"("userId", "createdAt");

CREATE TABLE "CommunityReport" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "groupId" TEXT,
  "postId" TEXT,
  "commentId" TEXT,
  "targetUserId" TEXT,
  "reporterId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "details" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "reviewedById" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityReport_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CommunityGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommunityReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CommunityComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityReport_status_createdAt_idx" ON "CommunityReport"("status", "createdAt");
CREATE INDEX "CommunityReport_groupId_status_idx" ON "CommunityReport"("groupId", "status");
CREATE INDEX "CommunityReport_reporterId_createdAt_idx" ON "CommunityReport"("reporterId", "createdAt");

CREATE TABLE "CommunityBlock" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "blockerId" TEXT NOT NULL,
  "blockedId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityBlock_blockerId_blockedId_key" UNIQUE ("blockerId", "blockedId")
);
CREATE INDEX "CommunityBlock_blockedId_createdAt_idx" ON "CommunityBlock"("blockedId", "createdAt");

CREATE TABLE "CommunityUserSetting" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "profileVisibility" TEXT NOT NULL DEFAULT 'members',
  "allowMentions" BOOLEAN NOT NULL DEFAULT true,
  "allowNotifications" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CommunityUserSetting_userId_key" UNIQUE ("userId")
);

CREATE TABLE "CommunityModerationHistory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "groupId" TEXT,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "details" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityModerationHistory_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CommunityGroup" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "CommunityModerationHistory_groupId_createdAt_idx" ON "CommunityModerationHistory"("groupId", "createdAt");
CREATE INDEX "CommunityModerationHistory_targetType_targetId_createdAt_idx" ON "CommunityModerationHistory"("targetType", "targetId", "createdAt");
CREATE INDEX "CommunityModerationHistory_actorId_createdAt_idx" ON "CommunityModerationHistory"("actorId", "createdAt");

CREATE TABLE "ContentRateLimitBucket" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "scope" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "resetAt" DATETIME NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "ContentRateLimitBucket_scope_keyHash_key" UNIQUE ("scope", "keyHash")
);
CREATE INDEX "ContentRateLimitBucket_resetAt_idx" ON "ContentRateLimitBucket"("resetAt");

CREATE TABLE "WebsiteComment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "contentType" TEXT NOT NULL,
  "contentId" TEXT NOT NULL,
  "targetSlug" TEXT NOT NULL,
  "parentId" TEXT,
  "authorId" TEXT,
  "guestName" TEXT,
  "guestEmail" TEXT,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "ipHash" TEXT,
  "approvedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "WebsiteComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "WebsiteComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "WebsiteComment_contentType_contentId_status_createdAt_idx" ON "WebsiteComment"("contentType", "contentId", "status", "createdAt");
CREATE INDEX "WebsiteComment_parentId_status_createdAt_idx" ON "WebsiteComment"("parentId", "status", "createdAt");
CREATE INDEX "WebsiteComment_authorId_createdAt_idx" ON "WebsiteComment"("authorId", "createdAt");
CREATE INDEX "WebsiteComment_ipHash_createdAt_idx" ON "WebsiteComment"("ipHash", "createdAt");

CREATE TABLE "WebsiteCommentReport" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "commentId" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "details" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "reviewedById" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "WebsiteCommentReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "WebsiteComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WebsiteCommentReport_commentId_reporterId_key" UNIQUE ("commentId", "reporterId")
);
CREATE INDEX "WebsiteCommentReport_status_createdAt_idx" ON "WebsiteCommentReport"("status", "createdAt");

CREATE TABLE "WebsiteCommentAudit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "commentId" TEXT NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "details" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WebsiteCommentAudit_commentId_createdAt_idx" ON "WebsiteCommentAudit"("commentId", "createdAt");
CREATE INDEX "WebsiteCommentAudit_actorId_createdAt_idx" ON "WebsiteCommentAudit"("actorId", "createdAt");

ALTER TABLE "SocialConversation" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'message';
ALTER TABLE "SocialConversation" ADD COLUMN "externalContextId" TEXT;
ALTER TABLE "SocialConversation" ADD COLUMN "contextUrl" TEXT;
ALTER TABLE "SocialConversation" ADD COLUMN "contextTitle" TEXT;
ALTER TABLE "SocialConversation" ADD COLUMN "syncState" TEXT NOT NULL DEFAULT 'webhook';
ALTER TABLE "SocialConversation" ADD COLUMN "lastSyncAt" DATETIME;
CREATE INDEX "SocialConversation_kind_lastMessageAt_idx" ON "SocialConversation"("kind", "lastMessageAt");
CREATE INDEX "SocialConversation_externalContextId_idx" ON "SocialConversation"("externalContextId");
