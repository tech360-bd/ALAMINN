-- Additive experimental AgentOS approval-control columns + draft table (Phase 5 core).
-- Do not apply to existing databases without the migration safety procedure and separate approval.
ALTER TABLE "AgentOsApproval" ADD COLUMN "payloadDigest" TEXT;
ALTER TABLE "AgentOsApproval" ADD COLUMN "nonce" TEXT;
ALTER TABLE "AgentOsApproval" ADD COLUMN "consumedAt" DATETIME;
CREATE TABLE "AgentOsDraft" (
 "id" TEXT NOT NULL PRIMARY KEY, "taskId" TEXT NOT NULL, "tool" TEXT NOT NULL,
 "payload" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'draft',
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AgentOsDraft_taskId_idx" ON "AgentOsDraft"("taskId");
