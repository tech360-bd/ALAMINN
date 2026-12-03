import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { CANONICAL_AGENT_ID } from "@/lib/agent/capabilities";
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

/**
 * The AiTask left the state this worker expected (an operator changed or
 * removed it). That is a state conflict, never a provider failure: the job is
 * closed as `task_not_queued` / `task_state_changed` and the task is left
 * exactly as the operator left it.
 */
export class AgentWorkflowTaskStateError extends Error {
  readonly errorCode: "task_not_queued" | "task_state_changed";

  constructor(message: string, errorCode: "task_not_queued" | "task_state_changed") {
    super(message);
    this.name = "AgentWorkflowTaskStateError";
    this.errorCode = errorCode;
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

async function claimNextAgentWorkflowJob(
  now = new Date(),
  filter?: { agentIdentityId?: string | null },
) {
  // Multiple workers may read the same row; only one compare-and-set succeeds.
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = await db.agentWorkflowJob.findFirst({
      where: {
        status: "queued",
        // The job's own budget decides, so a row queued at `maxAttempts`
        // (requeued before generation) is never left unclaimable forever.
        attempts: { lt: db.agentWorkflowJob.fields.maxAttempts },
        ...(filter?.agentIdentityId !== undefined
          ? { task: { agentIdentityId: filter.agentIdentityId } }
          : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        taskId: true,
        attempts: true,
        requestedProvider: true,
        requestedModel: true,
        requestedTier: true,
        task: {
          select: {
            id: true,
            status: true,
            agentIdentityId: true,
            approvalRequired: true,
            requesterId: true,
            workflow: true,
            objective: true,
          },
        },
      },
    });
    if (!candidate) return null;

    // If the underlying AiTask is no longer queued (e.g. cancelled/deleted/already finalized), cancel the stale job atomically.
    if (!candidate.task || candidate.task.status !== "queued") {
      await db.agentWorkflowJob.updateMany({
        where: { id: candidate.id, status: "queued", attempts: candidate.attempts },
        data: { status: "failed", errorCode: "task_not_queued", finishedAt: now },
      });
      continue;
    }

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
    if (task.count !== 1) throw new AgentWorkflowTaskStateError("Agent workflow task is not queued.", "task_not_queued");
  });
}

/** Close a job whose task left the expected state, without touching the task. Returns false when the lease is gone. */
export async function cancelWorkflowJobForTaskState(
  job: { id: string; taskId: string; leaseToken: string },
  errorCode: "task_not_queued" | "task_state_changed",
): Promise<boolean> {
  const now = new Date();
  return db.$transaction(async (tx) => {
    const cancelled = await tx.agentWorkflowJob.updateMany({
      where: { id: job.id, taskId: job.taskId, status: "running", leaseToken: job.leaseToken },
      data: { status: "failed", leaseToken: null, leaseUntil: null, errorCode, finishedAt: now },
    });
    if (cancelled.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        action: "agent.workflow_cancelled",
        resource: "AgentWorkflowJob",
        resourceId: job.id,
        meta: JSON.stringify({ taskId: job.taskId, errorCode }),
      },
    });
    return true;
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
  job: {
    id: string;
    taskId: string;
    leaseToken: string;
    agentIdentityId?: string | null;
    requesterId?: string | null;
    workflow?: string;
    objective?: string;
  },
  generated: Awaited<ReturnType<typeof generateAiTaskDraft>>,
): Promise<void> {
  const now = new Date();
  // Canonical Agent workflows MUST NEVER bypass human approval (pre-approval execution block).
  const nextStatus =
    job.agentIdentityId === CANONICAL_AGENT_ID ? "awaiting-approval" : generated.nextStatus;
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
      data: {
        status: nextStatus,
        result: generated.result,
        ...(nextStatus === "delivered" ? { completedAt: now } : {}),
      },
    });
    if (task.count !== 1) throw new AgentWorkflowTaskStateError("Agent workflow changed before its result was persisted.", "task_state_changed");
    await tx.auditLog.create({
      data: {
        action: "agent.workflow_completed",
        resource: "AgentWorkflowJob",
        resourceId: job.id,
        meta: JSON.stringify({
          taskId: job.taskId,
          agentIdentityId: job.agentIdentityId ?? null,
          status: nextStatus,
          providerUsed: generated.providerUsed.slice(0, 60),
          modelUsed: generated.modelUsed.slice(0, 100),
        }),
      },
    });
  });

  // The notification is a best-effort side effect: it runs after the fenced
  // write has committed, so it can neither roll the result back nor be lost
  // silently inside the transaction.
  if (job.requesterId) {
    try {
      await db.notification.create({
        data: {
          userId: job.requesterId,
          type: "ai_task",
          title:
            nextStatus === "awaiting-approval"
              ? `AI draft ready for approval: ${job.objective ?? job.taskId}`
              : `AI task delivered: ${job.objective ?? job.taskId}`,
          message:
            nextStatus === "awaiting-approval"
              ? `Workflow "${job.workflow ?? "task"}" generated a draft deliverable and is awaiting human review.`
              : `Workflow "${job.workflow ?? "task"}" completed and is ready in AI Assistant.`,
          link: nextStatus === "awaiting-approval" ? "/admin/approvals" : "/admin/ai-assistant",
        },
      });
    } catch (error) {
      logger.warn("agent workflow notification could not be created", {
        jobId: job.id,
        taskId: job.taskId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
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
export async function processAgentWorkflowQueue(
  options: { limit?: number; agentIdentityId?: string | null } = {},
) {
  const recovery = await recoverExpiredAgentWorkflowJobs();
  const limit = Number.isInteger(options.limit) ? Math.max(1, Math.min(options.limit!, MAX_BATCH_SIZE)) : 1;
  let claimed = 0;
  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  let lostLease = 0;

  while (claimed < limit) {
    const queued = await claimNextAgentWorkflowJob(
      new Date(),
      options.agentIdentityId !== undefined ? { agentIdentityId: options.agentIdentityId } : undefined,
    );
    if (!queued) break;
    claimed++;
    const job = {
      id: queued.id,
      taskId: queued.taskId,
      leaseToken: queued.leaseToken,
      agentIdentityId: queued.task?.agentIdentityId ?? null,
      requesterId: queued.task?.requesterId ?? null,
      workflow: queued.task?.workflow,
      objective: queued.task?.objective,
    };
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
      } else if (error instanceof AgentWorkflowTaskStateError) {
        // The task was changed or removed while this worker held the lease.
        // Close the job as a state conflict; the task keeps the operator's state.
        const closed = await cancelWorkflowJobForTaskState(job, error.errorCode);
        if (closed) cancelled++;
        else lostLease++;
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

  return { claimed, completed, failed, cancelled, lostLease, recovery };
}
