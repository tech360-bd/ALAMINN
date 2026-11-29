-- Persist background execution claims independently from the workflow draft.
-- Expired claims are fenced and reconciled before they can be claimed again.
CREATE TABLE "AgentWorkflowJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "taskId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "requestedProvider" TEXT NOT NULL DEFAULT 'auto',
  "requestedModel" TEXT,
  "requestedTier" TEXT NOT NULL DEFAULT 'flagship',
  "leaseToken" TEXT,
  "leaseUntil" DATETIME,
  "providerStartedAt" DATETIME,
  "errorCode" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  "finishedAt" DATETIME,
  CONSTRAINT "AgentWorkflowJob_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AiTask"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentWorkflowJob_status_createdAt_idx" ON "AgentWorkflowJob"("status", "createdAt");
CREATE INDEX "AgentWorkflowJob_status_leaseUntil_idx" ON "AgentWorkflowJob"("status", "leaseUntil");
CREATE INDEX "AgentWorkflowJob_taskId_createdAt_idx" ON "AgentWorkflowJob"("taskId", "createdAt");
