import { BoundedBodyReadError, readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createHash } from "crypto";
import { requirePermission } from "@/lib/auth";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { enqueueAgentWorkflowJob } from "@/lib/agent/workflow-queue";
import { parseAiTaskCreateInput } from "@/lib/ai/task-input";
import { createRateLimiter } from "@/lib/security/rate-limit";

// ─── JSON envelope helpers ──────────────────────────────────────
function ok(data: unknown, message = "OK", meta: Record<string, unknown> = {}) {
  return NextResponse.json({ success: true, message, data, meta, errors: [] });
}
function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

// ─── Rate limiting (10 req/min per IP) ──────────────────────────
const RATE_LIMIT = 10;
const RATE_WINDOW = 60_000;
const limiter = createRateLimiter({ limit: RATE_LIMIT, windowMs: RATE_WINDOW, maxKeys: 5000 });

function rateLimited(key: string) {
  return !limiter.consume(key).allowed;
}

// ─── GET handler: list tasks (requires ai_tasks.view) ────────────
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) {
    return NextResponse.json(
      { success: false, message: guard.response.status === 401 ? "Authentication required." : "Insufficient permissions.", data: null, meta: {}, errors: [guard.response.status === 401 ? "unauthenticated" : "forbidden"] },
      { status: guard.response.status }
    );
  }

  try {
    const tasks = await db.aiTask.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { requester: { select: { name: true } } },
    });
    const data = tasks.map((t) => ({
      id: t.id,
      workflow: t.workflow,
      objective: t.objective,
      status: t.status,
      sensitivity: t.sensitivity,
      createdAt: t.createdAt.toISOString(),
      requesterName: t.requester?.name || null,
    }));
    return NextResponse.json({ success: true, message: "AI tasks fetched.", data: { tasks: data }, meta: { count: data.length }, errors: [] });
  } catch (e) {
    console.error("[ai/tasks] GET error", e);
    return NextResponse.json({ success: false, message: "Internal error.", data: null, meta: {}, errors: ["server_error"] }, { status: 500 });
  }
}

// ─── POST handler: create task (requires ai_tasks.create) ────────
export async function POST(req: NextRequest) {
  // ─── AUTHORIZATION ───────────────────────────────────────────
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) {
    return NextResponse.json(
      { success: false, message: guard.response.status === 401 ? "Authentication required." : "Insufficient permissions.", data: null, meta: {}, errors: [guard.response.status === 401 ? "unauthenticated" : "forbidden"] },
      { status: guard.response.status }
    );
  }
  const requester = guard.session;

  try {
    let body: unknown;
    try {
      body = await readBoundedJsonOrThrow(req);
    } catch (error) {
      if (error instanceof BoundedBodyReadError) return fail("Invalid request body.", [error.code], error.status);
      return fail("Invalid request body.", ["invalid_json"]);
    }
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    // Rate limit
    const ip = rateLimitKey(req);
    const hash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    if (rateLimited(hash)) {
      return fail("Too many requests. Please try again shortly.", ["rate_limited"], 429);
    }

    // Validate required fields and column widths.
    const parsed = parseAiTaskCreateInput(body, { promptFallsBackToObjective: true });
    if (!parsed.ok) return fail("Validation failed.", parsed.errors, 422);
    const input = parsed.value;
    const { workflow, objective, prompt, project, deadline } = input;

    // Never jump directly to `awaiting-approval` before a draft is generated.
    // Enqueue into the single canonical `AgentWorkflowJob` lease queue when `executeNow` is true.
    const initialStatus = input.executeNow ? "queued" : "draft";

    const { task, job } = await db.$transaction(async (tx) => {
      const createdTask = await tx.aiTask.create({
        data: {
          requesterId: requester.userId,
          workflow,
          objective,
          prompt,
          sensitivity: input.sensitivity,
          outputFormat: input.outputFormat,
          approvalRequired: input.approvalRequired,
          project,
          deadline,
          status: initialStatus,
        },
        include: { requester: { select: { name: true, email: true } } },
      });
      const queuedJob = input.executeNow
        ? await enqueueAgentWorkflowJob(tx, {
            taskId: createdTask.id,
            requestedProvider: input.preferredProvider,
            requestedModel: input.preferredModel,
            requestedTier: input.tier,
          })
        : null;
      return { task: createdTask, job: queuedJob };
    });

    // Audit log
    await db.auditLog.create({
      data: {
        actorId: requester.userId,
        action: "ai-task.created",
        resource: "ai-task",
        resourceId: task.id,
        meta: JSON.stringify({
          workflow,
          sensitivity: input.sensitivity,
          status: task.status,
          jobId: job?.id ?? null,
          requesterEmail: requester.email,
        }),
        ipHash: hash,
      },
    });

    return ok(
      {
        id: task.id,
        workflow: task.workflow,
        objective: task.objective,
        sensitivity: task.sensitivity,
        outputFormat: task.outputFormat,
        approvalRequired: task.approvalRequired,
        project: task.project,
        status: task.status,
        jobId: job?.id ?? null,
        createdAt: task.createdAt.toISOString(),
        requestedBy: requester.email,
      },
      input.executeNow ? "AI task queued for durable background generation." : "AI task draft created.",
      { requestId: task.id, jobId: job?.id ?? null }
    );
  } catch (e) {
    console.error("[ai/tasks] error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}
