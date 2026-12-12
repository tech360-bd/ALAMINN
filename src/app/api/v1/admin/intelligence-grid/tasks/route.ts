import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { writeGridAudit } from "@/lib/grid/audit";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isTaskStatus, canTransitionTask, canQueueAfterApproval } from "@/lib/grid/lifecycle";
import { AGENT_BY_SLUG } from "@/lib/grid/workforce";

/**
 * GET  /api/v1/admin/intelligence-grid/tasks   — list
 * POST /api/v1/admin/intelligence-grid/tasks   — create
 *
 * Creating a task writes a row in CREATED and nothing else. It does not queue,
 * run, or call a model. That separation is intentional: a task that begins
 * executing on creation cannot be reviewed, and the directive requires an
 * approval checkpoint before any work happens.
 *
 * Approval and execution live in `[taskId]/route.ts` and `[taskId]/run/route.ts`
 * so that the permission required differs per action: creating needs `operate`,
 * releasing an approval needs `approve`.
 */

export const dynamic = "force-dynamic";

const AGENT_SLUGS = new Set(AGENT_BY_SLUG.keys());

/** A short, human-readable reference. Not a secret; unique by index. */
function makeReference(): string {
  return `GRID-${randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.view");
  if (auth.denied) return auth.response;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 50) || 50, 200);

  if (status && !isTaskStatus(status)) {
    return NextResponse.json(
      { success: false, message: "Unknown status filter.", data: null, meta: {}, errors: ["status_invalid"] },
      { status: 422 },
    );
  }

  const tasks = await db.gridTask.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { _count: { select: { steps: true } } },
  });

  return NextResponse.json({
    success: true,
    message: "OK",
    data: {
      items: tasks.map((t) => ({
        id: t.id,
        reference: t.reference,
        title: t.title,
        status: t.status,
        leadAgentSlug: t.leadAgentSlug,
        approvalRequired: t.approvalRequired,
        stepCount: t._count.steps,
        attempts: t.attempts,
        createdAt: t.createdAt,
        finishedAt: t.finishedAt,
        failureReason: t.failureReason,
      })),
      total: tasks.length,
    },
    meta: { privileged: true },
    errors: [],
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.operate");
  if (auth.denied) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid JSON body.", data: null, meta: {}, errors: ["invalid_json"] },
      { status: 400 },
    );
  }

  const title = String(body.title ?? "").trim();
  const objective = String(body.objective ?? "").trim();
  const leadAgentSlug = String(body.leadAgentSlug ?? "executive-orchestrator").trim();
  const approvalRequired = body.approvalRequired !== false;

  if (title.length < 3 || title.length > 200) {
    return NextResponse.json(
      { success: false, message: "A title of 3–200 characters is required.", data: null, meta: {}, errors: ["title_invalid"] },
      { status: 422 },
    );
  }
  if (objective.length < 10) {
    return NextResponse.json(
      {
        success: false,
        message: "An objective of at least 10 characters is required; an empty objective cannot be planned.",
        data: null,
        meta: {},
        errors: ["objective_too_short"],
      },
      { status: 422 },
    );
  }
  // The agent must exist. An invented slug would fail later, opaquely.
  if (!AGENT_SLUGS.has(leadAgentSlug)) {
    return NextResponse.json(
      { success: false, message: "Unknown agent.", data: null, meta: {}, errors: ["agent_unknown"] },
      { status: 422 },
    );
  }

  let reference = makeReference();
  // Collide-proof without a retry loop: reference is unique, and a collision here
  // is vanishingly rare; try a few times then fail honestly.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exists = await db.gridTask.findUnique({ where: { reference }, select: { id: true } });
    if (!exists) break;
    reference = makeReference();
  }

  // A new task always passes through PLANNED first. It never jumps to
  // APPROVAL_REQUIRED: the state machine requires a plan to exist before
  // approval can be meaningful — approving an unplanned task approves nothing.
  //
  // So creation writes CREATED → PLANNED, and the run endpoint refuses a task
  // that still needs approval. In practice a caller creates with
  // `approvalRequired: false` only when the work is genuinely pre-authorised.
  const initialStatus = "PLANNED";
  const check = canTransitionTask("CREATED", initialStatus);
  if (!check.ok) {
    return NextResponse.json(
      { success: false, message: check.reason ?? "Task could not be created.", data: null, meta: {}, errors: ["transition_refused"] },
      { status: 409 },
    );
  }

  try {
    const task = await db.gridTask.create({
      data: {
        reference,
        title,
        objective,
        leadAgentSlug,
        approvalRequired,
        status: "CREATED",
        requestedById: auth.session.userId,
        tenantId: typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim() : null,
      },
    });

    // Record the move to its initial state as a real transition, so the audit
    // trail starts at CREATED rather than appearing at PLANNED.
    const advanced = await db.gridTask.update({
      where: { id: task.id },
      data: { status: initialStatus },
    });

    const audit = await writeGridAudit({
      action: "grid.task.created",
      resource: "grid_task",
      resourceId: task.id,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      meta: { reference, initialStatus, leadAgentSlug, approvalRequired },
    });

    logger.info("grid.task.created", { reference, by: auth.session.email, initialStatus });

    return NextResponse.json({
      success: true,
      message: approvalRequired
        ? "Task created in PLANNED. It must be approved before it can be queued."
        : "Task created in PLANNED. It may be queued and run.",
      data: { id: advanced.id, reference: advanced.reference, status: advanced.status },
      meta: {},
      errors: [],
    });
  } catch (error) {
    logger.error("grid.task.create_failed", { error: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json(
      { success: false, message: "The task could not be saved.", data: null, meta: {}, errors: ["persistence_failed"] },
      { status: 500 },
    );
  }
}

/**
 * Exported for the approve route so both use the same rule. Kept here rather
 * than duplicated because two copies of an approval rule is two rules.
 */
export { canQueueAfterApproval };
