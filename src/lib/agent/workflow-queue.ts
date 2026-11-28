import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import type { ModelSpeedTier } from "@/lib/ai/free-providers";
import { generateAiTaskDraft } from "@/lib/ai/workflow-executor";

export const AGENT_WORKFLOW_JOB_LEASE_MS = 5 * 60_000;
export const AGENT_WORKFLOW_JOB_HEARTBEAT_MS = 30_000;
export const AGENT_WORKFLOW_JOB_MAX_ATTEMPTS = 3;

const MAX_BATCH_SIZE = 5;
const UNKNOWN_OUTCOME_RESULT = "**Execution stopped:** the worker lease expired after AI generation began, so the provider outcome is unknown. No approval is pending. Review provider usage before creating a new draft.";
const WORKER_RETRY_EXHAUSTED_RESULT = "**Execution stopped:** the worker repeatedly exited before generation began. No provider result or approval is pending; submit a new workflow draft to retry.";
const PROVIDER_FAILURE_RESULT = "**Execution failed:** the configured AI provider could not produce a draft. No human approval is pending.";

function resolveWorkflowTier(value: string | undefined): ModelSpeedTier | "auto" {
  return value === "fast" || value === "flagship" || value === "reasoning" || value === "auto" ? value : "flagship";
}

export class AgentWorkflowLeaseLostError extends Error {
  constructor() {
    super("Agent workflow lease is no longer held by this worker.");
    this.name = "AgentWorkflowLeaseLostError";
  }
}

export async function enqueueAgentWorkflowJob(
  tx: Prisma.TransactionClient,
  input: {
    taskId: string;
    requestedProvider?: string;
    requestedModel?: string;
    requestedTier?: string;
    maxAttempts?: number;
  },
) {
  const requestedProvider = resolveChatProvider(input.requestedProvider);
  const requestedModel = input.requestedModel?.trim().slice(0, 120) || null;
  const maxAttempts = Number.isInteger(input.maxAttempts)
    ? Math.max(1, Math.min(input.maxAttempts!, AGENT_WORKFLOW_JOB_MAX_ATTEMPTS))
    : AGENT_WORKFLOW_JOB_MAX_ATTEMPTS;
  return tx.agentWorkflowJob.create({
    data: {
      id: `awj_${randomUUID().replaceAll("-", "")}`,
      taskId: input.taskId,
      status: "queued",
      attempts: 0,
      maxAttempts,
      requestedProvider,
      requestedModel,
      requestedTier: resolveWorkflowTier(input.requestedTier),
    },
  });
}

type ExpiredJob = {
  id: string;
  taskId: string;
  attempts: number;
  maxAttempts: number;
  leaseToken: string | null;
  providerStartedAt: Date | null;
};

type RecoverySummary = {
  requeuedBeforeGeneration: number;
  failedUnknownOutcome: number;
  failedBeforeGeneration: number;
};

async function recoverExpiredAgentWorkflowJobs(now = new Date()): Promise<RecoverySummary> {
  const stale = await db.agentWorkflowJob.findMany({
    where: { status: "running", leaseUntil: { lte: now } },
    orderBy: [{ leaseUntil: "asc" }, { createdAt: "asc" }],
    take: 50,
    select: { id: true, taskId: true, attempts: true, maxAttempts: true, leaseToken: true, providerStartedAt: true },
  }) as ExpiredJob[];
  const summary: RecoverySummary = { requeuedBeforeGeneration: 0, failedUnknownOutcome: 0, failedBeforeGeneration: 0 };

  for (const job of stale) {
    const result = await db.$transaction(async (tx) => {
      if (job.providerStartedAt) {
        const changed = await tx.agentWorkflowJob.updateMany({
          where: {
            id: job.id,
            status: "running",
            leaseToken: job.leaseToken,
            leaseUntil: { lte: now },
            providerStartedAt: { not: null },
          },
          data: { status: "failed", leaseToken: null, leaseUntil: null, errorCode: "provider_outcome_unknown", finishedAt: now },
        });
        if (changed.count !== 1) return "raced" as const;
        await tx.aiTask.updateMany({
          where: { id: job.taskId, status: "processing" },
          data: { status: "failed", result: UNKNOWN_OUTCOME_RESULT, completedAt: now },
        });
        await tx.auditLog.create({
          data: {
            action: "agent.workflow_outcome_unknown",
            resource: "AgentWorkflowJob",
            resourceId: job.id,
            meta: JSON.stringify({ taskId: job.taskId, errorCode: "provider_outcome_unknown", attempts: job.attempts }),
          },
        });
        return "unknown" as const;
      }

      if (job.attempts < job.maxAttempts) {
        const changed = await tx.agentWorkflowJob.updateMany({
          where: {
            id: job.id,
            status: "running",
            leaseToken: job.leaseToken,
            leaseUntil: { lte: now },
            providerStartedAt: null,
            attempts: job.attempts,
          },
          data: { status: "queued", leaseToken: null, leaseUntil: null, errorCode: null },
        });
        if (changed.count !== 1) return "raced" as const;
        await tx.auditLog.create({
          data: {
            action: "agent.workflow_requeued",
            resource: "AgentWorkflowJob",
            resourceId: job.id,
            meta: JSON.stringify({ taskId: job.taskId, attempts: job.attempts, reason: "worker_lease_expired_before_generation" }),
          },
        });
        return "requeued" as const;
      }

      const changed = await tx.agentWorkflowJob.updateMany({
        where: {
          id: job.id,
          status: "running",
          leaseToken: job.leaseToken,
          leaseUntil: { lte: now },
          providerStartedAt: null,
          attempts: job.attempts,
        },
        data: { status: "failed", leaseToken: null, leaseUntil: null, errorCode: "worker_retry_exhausted", finishedAt: now },
      });
      if (changed.count !== 1) return "raced" as const;
      await tx.aiTask.updateMany({
        where: { id: job.taskId, status: { in: ["queued", "processing"] } },
        data: { status: "failed", result: WORKER_RETRY_EXHAUSTED_RESULT, completedAt: now },
      });
      await tx.auditLog.create({
        data: {
          action: "agent.workflow_worker_exhausted",
          resource: "AgentWorkflowJob",
          resourceId: job.id,
          meta: JSON.stringify({ taskId: job.taskId, errorCode: "worker_retry_exhausted", attempts: job.attempts }),
        },
      });
      return "exhausted" as const;
    });

    if (result === "requeued") summary.requeuedBeforeGeneration++;
    if (result === "unknown") summary.failedUnknownOutcome++;
    if (result === "exhausted") summary.failedBeforeGeneration++;
  }
  return summary;
}

async function claimNextAgentWorkflowJob(now = new Date()) {
  // Multiple workers may read the same row; only one compare-and-set succeeds.
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = await db.agentWorkflowJob.findFirst({
      where: { status: "queued", attempts: { lt: AGENT_WORKFLOW_JOB_MAX_ATTEMPTS } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, taskId: true, attempts: true, requestedProvider: true, requestedModel: true, requestedTier: true },
    });
    if (!candidate) return null;
    const token = randomUUID();
    const changed = await db.agentWorkflowJob.updateMany({
      where: { id: candidate.id, status: "queued", attempts: candidate.attempts },
      data: {
        status: "running",
        attempts: { increment: 1 },
        leaseToken: token,
        leaseUntil: new Date(now.getTime() + AGENT_WORKFLOW_JOB_LEASE_MS),
      },
    });
    if (changed.count === 1) return { ...candidate, leaseToken: token };
  }
  return null;
}

async function markProviderStarted(jobId: string, taskId: string, leaseToken: string): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    const claimed = await tx.agentWorkflowJob.updateMany({
      where: {
        id: jobId,
        taskId,
        status: "running",
        leaseToken,
        leaseUntil: { gt: now },
        providerStartedAt: null,
      },
      data: {
        providerStartedAt: now,
        leaseUntil: new Date(now.getTime() + AGENT_WORKFLOW_JOB_LEASE_MS),
      },
    });
    if (claimed.count !== 1) throw new AgentWorkflowLeaseLostError();
    const task = await tx.aiTask.updateMany({
      where: { id: taskId, status: "queued" },
      data: { status: "processing" },
    });
    if (task.count !== 1) throw new Error("Agent workflow task is not queued.");
  });
}

function startLeaseHeartbeat(jobId: string, leaseToken: string, controller: AbortController) {
  let inFlight = false;
  const interval = setInterval(async () => {
    if (inFlight || controller.signal.aborted) return;
    inFlight = true;
    const now = new Date();
    try {
      const changed = await db.agentWorkflowJob.updateMany({
        where: { id: jobId, status: "running", leaseToken, leaseUntil: { gt: now } },
        data: { leaseUntil: new Date(now.getTime() + AGENT_WORKFLOW_JOB_LEASE_MS) },
      });
      if (changed.count !== 1) controller.abort(new AgentWorkflowLeaseLostError());
    } catch {
      controller.abort(new AgentWorkflowLeaseLostError());
    } finally {
      inFlight = false;
    }
  }, AGENT_WORKFLOW_JOB_HEARTBEAT_MS);
  interval.unref?.();
  return interval;
}

async function finishWorkflowJobSuccess(
  job: { id: string; taskId: string; leaseToken: string },
  generated: Awaited<ReturnType<typeof generateAiTaskDraft>>,
): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    const completed = await tx.agentWorkflowJob.updateMany({
      where: {
        id: job.id,
        taskId: job.taskId,
        status: "running",
        leaseToken: job.leaseToken,
        leaseUntil: { gt: now },
        providerStartedAt: { not: null },
      },
      data: { status: "completed", leaseToken: null, leaseUntil: null, errorCode: null, finishedAt: now },
    });
    if (completed.count !== 1) throw new AgentWorkflowLeaseLostError();
    const task = await tx.aiTask.updateMany({
      where: { id: job.taskId, status: "processing" },
      data: { status: generated.nextStatus, result: generated.result, completedAt: now },
    });
    if (task.count !== 1) throw new Error("Agent workflow changed before its result was persisted.");
    await tx.auditLog.create({
      data: {
        action: "agent.workflow_completed",
        resource: "AgentWorkflowJob",
        resourceId: job.id,
        meta: JSON.stringify({
          taskId: job.taskId,
          status: generated.nextStatus,
          providerUsed: generated.providerUsed.slice(0, 60),
          modelUsed: generated.modelUsed.slice(0, 100),
        }),
      },
    });
  });
}

async function finishWorkflowJobFailure(job: { id: string; taskId: string; leaseToken: string }): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    const failed = await tx.agentWorkflowJob.updateMany({
      where: {
        id: job.id,
        taskId: job.taskId,
        status: "running",
        leaseToken: job.leaseToken,
        leaseUntil: { gt: now },
      },
      data: { status: "failed", leaseToken: null, leaseUntil: null, errorCode: "provider_unavailable", finishedAt: now },
    });
    if (failed.count !== 1) throw new AgentWorkflowLeaseLostError();
    await tx.aiTask.updateMany({
      where: { id: job.taskId, status: "processing" },
      data: { status: "failed", result: PROVIDER_FAILURE_RESULT, completedAt: now },
    });
    await tx.auditLog.create({
      data: {
        action: "agent.workflow_failed",
        resource: "AgentWorkflowJob",
        resourceId: job.id,
        meta: JSON.stringify({ taskId: job.taskId, errorCode: "provider_unavailable" }),
      },
    });
  });
}

/** Process queued drafts without external side effects. Results are persisted only while the worker still holds its lease. */
export async function processAgentWorkflowQueue(options: { limit?: number } = {}) {
  const recovery = await recoverExpiredAgentWorkflowJobs();
  const limit = Number.isInteger(options.limit) ? Math.max(1, Math.min(options.limit!, MAX_BATCH_SIZE)) : 1;
  let claimed = 0;
  let completed = 0;
  let failed = 0;
  let lostLease = 0;

  while (claimed < limit) {
    const queued = await claimNextAgentWorkflowJob();
    if (!queued) break;
    claimed++;
    const job = { id: queued.id, taskId: queued.taskId, leaseToken: queued.leaseToken };
    const controller = new AbortController();
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    try {
      await markProviderStarted(job.id, job.taskId, job.leaseToken);
      heartbeat = startLeaseHeartbeat(job.id, job.leaseToken, controller);
      const generated = await generateAiTaskDraft(job.taskId, {
        preferredProvider: resolveChatProvider(queued.requestedProvider),
        ...(queued.requestedModel ? { preferredModel: queued.requestedModel } : {}),
        tier: resolveWorkflowTier(queued.requestedTier),
        signal: controller.signal,
      });
      await finishWorkflowJobSuccess(job, generated);
      completed++;
    } catch (error) {
      if (error instanceof AgentWorkflowLeaseLostError || controller.signal.reason instanceof AgentWorkflowLeaseLostError) {
        lostLease++;
      } else {
        try {
          await finishWorkflowJobFailure(job);
          failed++;
        } catch (finishError) {
          if (finishError instanceof AgentWorkflowLeaseLostError) lostLease++;
          else throw finishError;
        }
      }
    } finally {
      if (heartbeat) clearInterval(heartbeat);
    }
  }

  return { claimed, completed, failed, lostLease, recovery };
}
