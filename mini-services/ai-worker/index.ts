/**
 * Alaminn.info — Standalone Background AI Worker (Port 3007)
 *
 * Uses the canonical `AgentWorkflowJob` lease queue (`processAgentWorkflowQueue`)
 * with atomic compare-and-set claims, heartbeats, `agentIdentityId` enforcement,
 * pre-approval execution block, and lease-expiry recovery.
 */

import { loadEnvConfig } from "../../src/lib/load-env";
loadEnvConfig();

import { db } from "../../src/lib/db";
import {
  enqueueAgentWorkflowJob,
  processAgentWorkflowQueue,
} from "../../src/lib/agent/workflow-queue";
import Bun_, {
  isBrowserOriginatedRequest,
  verifyInternalServiceRequest,
} from "../_shared/bun-shim";

const rawPort = Number.parseInt(process.env.AI_WORKER_PORT || "3007", 10);
const PORT = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3007;
const rawPoll = Number(process.env.AI_WORKER_POLL_MS || 5000);
const POLL_MS = Number.isFinite(rawPoll) && rawPoll > 0 ? Math.max(1000, Math.floor(rawPoll)) : 5000;
const MAX_CONCURRENCY = 2;

let activeRuns = 0;
let lastPollAt: string | null = null;
let totalCompleted = 0;
let totalFailed = 0;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function backfillLegacyQueuedAiTasks(limit = 5): Promise<number> {
  const orphans = await db.aiTask.findMany({
    where: {
      status: "queued",
      agentIdentityId: null,
      workflowJobs: { none: {} },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });

  let backfilled = 0;
  for (const orphan of orphans) {
    const created = await db.$transaction(async (tx) => {
      const stillOrphan = await tx.aiTask.findFirst({
        where: {
          id: orphan.id,
          status: "queued",
          agentIdentityId: null,
          workflowJobs: { none: {} },
        },
        select: { id: true },
      });
      if (!stillOrphan) return false;
      await enqueueAgentWorkflowJob(tx, {
        taskId: orphan.id,
        requestedProvider: "auto",
        requestedTier: "flagship",
      });
      return true;
    });
    if (created) backfilled += 1;
  }
  return backfilled;
}

export async function runAiWorkerCycle(limit = 5) {
  const backfilled = await backfillLegacyQueuedAiTasks(limit);
  const summary = await processAgentWorkflowQueue({ limit });
  lastPollAt = new Date().toISOString();
  totalCompleted += summary.completed;
  totalFailed += summary.failed;
  return { backfilled, ...summary };
}

export async function handleAiWorkerRequest(req: Request): Promise<Response> {
  if (isBrowserOriginatedRequest(req)) {
    return json({ success: false, error: "Browser requests forbidden" }, 403);
  }
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === "/health" && req.method === "GET") {
    const isAuthed = verifyInternalServiceRequest(req).ok;
    if (!isAuthed) {
      return json({
        status: "healthy",
        service: "ai-worker",
        timestamp: new Date().toISOString(),
      });
    }
    try {
      const [queuedJobs, runningJobs] = await Promise.all([
        db.agentWorkflowJob.count({ where: { status: "queued" } }),
        db.agentWorkflowJob.count({ where: { status: "running" } }),
      ]);
      return json({
        status: "healthy",
        service: "ai-worker",
        timestamp: new Date().toISOString(),
        queuedJobs,
        runningJobs,
        activeRuns,
        lastPollAt,
        totalCompleted,
        totalFailed,
      });
    } catch {
      return json({ status: "unhealthy", service: "ai-worker", error: "Database unavailable" }, 503);
    }
  }

  const auth = verifyInternalServiceRequest(req);
  if (!auth.ok) {
    return json({ success: false, error: auth.error }, auth.status);
  }

  if (activeRuns >= MAX_CONCURRENCY) {
    return json({ success: false, error: "Service busy" }, 503);
  }

  activeRuns += 1;
  try {
    if (path === "/process" && req.method === "POST") {
      const rawBody = await req.text();
      let parsed: { limit?: number } = {};
      if (rawBody.trim()) {
        try {
          parsed = JSON.parse(rawBody) as { limit?: number };
        } catch {
          return json({ success: false, error: "Invalid JSON body" }, 400);
        }
      }
      const rawLimit = typeof parsed.limit === "number" && Number.isFinite(parsed.limit) ? Math.floor(parsed.limit) : 5;
      const limit = Math.max(1, Math.min(25, rawLimit));
      const summary = await runAiWorkerCycle(limit);
      return json({ success: true, data: summary });
    }
    return json({ error: "Not found" }, 404);
  } catch (err) {
    return json({ success: false, error: err instanceof Error ? err.message : "Internal error" }, 500);
  } finally {
    activeRuns -= 1;
  }
}

let stopRequested = false;

async function loop() {
  console.log(`[ai-worker] Started canonical AgentWorkflowJob consumer on 127.0.0.1:${PORT} (poll=${POLL_MS}ms).`);
  while (!stopRequested) {
    try {
      const res = await runAiWorkerCycle(5);
      await new Promise((r) => setTimeout(r, res.claimed === 0 ? POLL_MS : 100));
    } catch (e) {
      console.error("[ai-worker] Loop error:", e);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

if (process.env.MINI_SERVICE_NO_LISTEN !== "1" && !process.env.VITEST) {
  const server = await Bun_.serve({
    port: PORT,
    fetch: (req) =>
      handleAiWorkerRequest(req).catch((err: unknown) => {
        console.error("[ai-worker] Unhandled request error:", err instanceof Error ? err.message : String(err));
        return json({ success: false, error: "Internal server error" }, 500);
      }),
  });
  loop().catch((err: unknown) => {
    console.error("[ai-worker] Fatal loop error:", err);
  });
  const shutdown = () => {
    stopRequested = true;
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
