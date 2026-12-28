import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { CANONICAL_AGENT_ID } from "@/lib/agent/capabilities";
import { enqueueAgentWorkflowJob } from "@/lib/agent/workflow-queue";
import { parseAiTaskPatchInput } from "@/lib/ai/task-input";
import { CODE_PROPOSAL_WORKFLOW } from "@/lib/agent/code-proposals";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

interface RouteCtx { params: Promise<{ id: string }> }

const APPROVAL_PROTECTED_STATUSES = new Set(["approved", "rejected", "delivered"]);

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const item = await db.aiTask.findUnique({
    where: { id },
    include: { requester: true, approvals: { include: { reviewer: true } } },
  });
  if (!item) return fail("AI task not found.", ["not_found"], 404);
  return ok(item);
}

/** POST /api/v1/admin/ai-tasks/[id] — queue an authorized rerun for the background worker. */
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = (await readJson<Record<string, unknown>>(req)) || {};

  const existing = await db.aiTask.findUnique({ where: { id } });
  if (!existing) return fail("AI task not found.", ["not_found"], 404);
  if (existing.workflow === CODE_PROPOSAL_WORKFLOW) {
    return fail("Code proposals are review-only artifacts; revise through the local code workspace instead of queuing generation.", ["code_proposal_locked"], 409);
  }
  if (existing.agentIdentityId === CANONICAL_AGENT_ID) {
    return fail("Canonical Agent workflows can only be generated through the Agent workflow endpoint; create a new draft instead of re-running this task.", ["approval_locked"], 409);
  }
  if (["queued", "processing"].includes(existing.status)) {
    return fail("This AI task already has active execution; wait for its persisted result before retrying.", ["task_already_running"], 409);
  }
  if (existing.status === "awaiting-approval" || await db.aiApproval.count({ where: { taskId: id } }) > 0) {
    return fail("A draft that is awaiting or has received a human decision cannot be rerun; create a new task to preserve the reviewed version.", ["approval_locked"], 409);
  }

  // Preserve the existing explicit reviewer gate for terminal task states.
  if (existing.status === "approved" || existing.status === "delivered") {
    const canDecide = hasPermission(guard.session.role, "ai_approvals.decide");
    if (!canDecide || body.forceRerun !== true) {
      return fail(
        "Cannot overwrite an approved or delivered AI task without `ai_approvals.decide` permission and `forceRerun: true`.",
        ["approval_locked"],
        409
      );
    }
  }

  try {
    const queued = await db.$transaction(async (tx) => {
      const changed = await tx.aiTask.updateMany({
        where: { id, status: existing.status },
        data: { status: "queued", completedAt: null },
      });
      if (changed.count !== 1) throw new Error("task_state_conflict");
      const job = await enqueueAgentWorkflowJob(tx, {
        taskId: id,
        requestedProvider: body.preferredProvider ? String(body.preferredProvider) : "auto",
        requestedModel: body.preferredModel ? String(body.preferredModel) : undefined,
        requestedTier: body.tier ? String(body.tier) : "flagship",
      });
      const task = await tx.aiTask.findUnique({ where: { id } });
      if (!task) throw new Error("task_not_found");
      return { task, job };
    });
    await writeAudit(guard.session, "ai_task.rerun_queued", "AiTask", id, { jobId: queued.job.id });
    return ok(queued.task, "AI task queued for durable background generation.", { jobId: queued.job.id }, 202);
  } catch {
    return fail("Unable to queue AI task execution.", ["task_persistence_failed"], 503);
  }
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_tasks.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const b = body as Record<string, unknown>;
  const patch = parseAiTaskPatchInput(b);
  if (!patch.ok) return fail("AI task validation failed.", patch.errors, 422);

  // Enforce `ai_approvals.decide` before allowing direct approval/rejection/delivery status transitions (SEC-09)
  if (b.status !== undefined && APPROVAL_PROTECTED_STATUSES.has(String(b.status))) {
    if (!hasPermission(guard.session.role, "ai_approvals.decide")) {
      return fail(
        "Forbidden — missing permission: ai_approvals.decide",
        ["insufficient_permissions"],
        403
      );
    }
  }
  if (b.reviewerId !== undefined && !hasPermission(guard.session.role, "ai_approvals.decide")) {
    return fail(
      "Forbidden — missing permission: ai_approvals.decide",
      ["insufficient_permissions"],
      403
    );
  }

  try {
    const existing = await db.aiTask.findUnique({ where: { id } });
    if (!existing) return fail("AI task not found.", ["not_found"], 404);
    if (existing.workflow === CODE_PROPOSAL_WORKFLOW) {
      return fail("Code proposal artifacts cannot be overwritten; create a new proposal for revisions.", ["code_proposal_locked"], 409);
    }
    const isCanonicalWorkflow = existing.agentIdentityId === CANONICAL_AGENT_ID;
    if (isCanonicalWorkflow) {
      return fail("Canonical Agent workflow records are immutable through the generic task API; create a new workflow draft for revisions.", ["approval_locked"], 409);
    }
    if (
      (existing.status === "approved" || existing.status === "delivered") &&
      !hasPermission(guard.session.role, "ai_approvals.decide")
    ) {
      return fail(
        "Approved or delivered AI tasks cannot be modified without `ai_approvals.decide`.",
        ["approval_locked"],
        403
      );
    }

    const data = {
      ...(b.status !== undefined ? { status: String(b.status) } : {}),
      ...(b.result !== undefined ? { result: b.result ? String(b.result) : null } : {}),
      ...(patch.objective !== undefined ? { objective: patch.objective } : {}),
      ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
      ...(b.reviewerId !== undefined ? { reviewerId: b.reviewerId ? String(b.reviewerId) : null } : {}),
      ...(b.completedAt !== undefined ? { completedAt: b.completedAt ? new Date(String(b.completedAt)) : null } : {}),
    };
    const write = await db.aiTask.updateMany({
      where: isCanonicalWorkflow
        ? { id, agentIdentityId: CANONICAL_AGENT_ID, status: existing.status }
        : { id },
      data,
    });
    if (write.count !== 1) {
      return fail("The AI task changed while this update was being applied; reload before editing.", ["task_conflict"], 409);
    }
    const updated = await db.aiTask.findUnique({ where: { id } });
    if (!updated) return fail("AI task not found.", ["not_found"], 404);
    await writeAudit(guard.session, "ai_task.update", "AiTask", id, {
      status: updated.status,
    });
    return ok(updated, "AI task updated.");
  } catch (e) {
    return fail("Failed to update AI task.", [serverErrorId(e, "v1/admin/ai-tasks/[id]")], 500);
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    const existing = await db.aiTask.findUnique({ where: { id }, select: { id: true, agentIdentityId: true, status: true } });
    if (!existing) return fail("AI task not found.", ["not_found"], 404);
    if (existing.agentIdentityId === CANONICAL_AGENT_ID) {
      return fail("Canonical Agent workflow records are immutable audit history and cannot be deleted.", ["approval_locked"], 409);
    }
    await db.aiTask.delete({ where: { id } });
    await writeAudit(guard.session, "ai_task.delete", "AiTask", id);
    return NextResponse.json({ success: true, message: "AI task deleted.", data: null, meta: {}, errors: [] });
  } catch (e) {
    return fail("Failed to delete AI task.", [serverErrorId(e, "v1/admin/ai-tasks/[id]")], 500);
  }
}
