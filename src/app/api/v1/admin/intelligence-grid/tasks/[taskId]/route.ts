import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeGridAudit } from "@/lib/grid/audit";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import {
  canQueueAfterApproval,
  canTransitionTask,
  isTaskStatus,
  nextStatuses,
  planResumption,
} from "@/lib/grid/lifecycle";

/**
 * GET   /api/v1/admin/intelligence-grid/tasks/[taskId]       — full detail
 * PATCH /api/v1/admin/intelligence-grid/tasks/[taskId]       — status transition or approval
 *
 * The PATCH handler is the single place a task's status changes outside the
 * runner. It enforces three things the console relies on:
 *
 *   1. **Legal transitions only.** `canTransitionTask` is the same table the
 *      runner uses, so there is no second, looser path.
 *   2. **Approval is a record.** Releasing an APPROVAL_REQUIRED task requires a
 *      recorded approval with an approver, a timestamp and a reference. A caller
 *      cannot set `approved: true`.
 *   3. **Approval needs its own permission.** `intelligence_grid.operate` may
 *      create and cancel; `intelligence_grid.approve` is required to release.
 *      An operator who can run work cannot also authorise it.
 */

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ taskId: string }> };

function bad(message: string, status: number, errors: string[]) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

export async function GET(req: NextRequest, { params }: Params) {
  const auth = await requirePermission(req, "intelligence_grid.view");
  if (auth.denied) return auth.response;

  const { taskId } = await params;
  const task = await db.gridTask.findUnique({
    where: { id: taskId },
    include: { steps: { orderBy: { orderIndex: "asc" } } },
  });
  if (!task) return bad("No such task.", 404, ["not_found"]);

  // Show what would happen on resume. This is a read, so it is computed rather
  // than written — but it is the same function the runner uses, so the operator
  // is not being shown a nicer story than the runner will tell.
  const resumption = planResumption(
    task.steps.map((s) => ({ stepKey: s.stepKey, kind: s.kind, status: s.status })),
  );

  return NextResponse.json({
    success: true,
    message: "OK",
    data: {
      id: task.id,
      reference: task.reference,
      title: task.title,
      objective: task.objective,
      status: task.status,
      leadAgentSlug: task.leadAgentSlug,
      approvalRequired: task.approvalRequired,
      approvalRef: task.approvalRef,
      approvedById: task.approvedById,
      approvedAt: task.approvedAt,
      validationNote: task.validationNote,
      failureReason: task.failureReason,
      attempts: task.attempts,
      maxAttempts: task.maxAttempts,
      deadlineAt: task.deadlineAt,
      createdAt: task.createdAt,
      finishedAt: task.finishedAt,
      plan: task.plan ? JSON.parse(task.plan) : null,
      steps: task.steps,
      resumption,
      allowedNextStatuses: nextStatuses(task.status),
    },
    meta: { privileged: true },
    errors: [],
  });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { taskId } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad("Invalid JSON body.", 400, ["invalid_json"]);
  }

  const wantsApproval = body.action === "approve";
  const requestedStatus = typeof body.status === "string" ? body.status.trim() : null;

  // Permission depends on intent, decided before any read so an unauthorised
  // caller learns nothing about the task.
  const requiredPermission = wantsApproval ? "intelligence_grid.approve" : "intelligence_grid.operate";
  const auth = await requirePermission(req, requiredPermission);
  if (auth.denied) return auth.response;

  const task = await db.gridTask.findUnique({ where: { id: taskId } });
  if (!task) return bad("No such task.", 404, ["not_found"]);

  // ── Approval ──────────────────────────────────────────────────────────────
  if (wantsApproval) {
    if (task.status !== "APPROVAL_REQUIRED") {
      return bad("This task is not waiting for approval.", 409, ["not_awaiting_approval"]);
    }
    const candidate = {
      status: task.status,
      approvalRequired: task.approvalRequired,
      approvalRef: typeof body.approvalRef === "string" ? body.approvalRef.trim() : null,
      approvedById: auth.session.userId,
      approvedAt: new Date(),
    };
    const check = canQueueAfterApproval(candidate);
    if (!check.ok) {
      return bad(check.reason ?? "Approval record is incomplete.", 422, ["approval_incomplete"]);
    }

    const transition = canTransitionTask("APPROVAL_REQUIRED", "QUEUED");
    if (!transition.ok) return bad(transition.reason ?? "Cannot queue.", 409, ["transition_refused"]);

    const updated = await db.gridTask.update({
      where: { id: task.id },
      data: {
        status: "QUEUED",
        approvalRef: candidate.approvalRef,
        approvedById: auth.session.userId,
        approvedAt: candidate.approvedAt,
      },
    });

    const audit = await writeGridAudit({
      action: "grid.task.approved",
      resource: "grid_task",
      resourceId: task.id,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      approvalRef: candidate.approvalRef,
      result: "ok",
      meta: {
        previousStatus: task.status,
        newStatus: updated.status,
      },
    });

    logger.info("grid.task.approved", { reference: task.reference, by: auth.session.email });

    return NextResponse.json({
      success: true,
      message: "Approval recorded. The task is queued, not started.",
      data: { id: updated.id, status: updated.status },
      meta: {},
      errors: [],
    });
  }

  // ── Plain transition ──────────────────────────────────────────────────────
  if (!requestedStatus) return bad("A status or an approve action is required.", 422, ["status_required"]);
  if (!isTaskStatus(requestedStatus)) return bad("Unknown status.", 422, ["status_invalid"]);

  // Approval-gated queueing must go through the approve action, which records
  // the approver. Allowing a bare PATCH to QUEUED would be a way around it.
  if (task.status === "APPROVAL_REQUIRED" && requestedStatus === "QUEUED") {
    return bad(
      "A task waiting for approval is released with action=approve, which records who approved it.",
      409,
      ["use_approve_action"],
    );
  }

  const check = canTransitionTask(task.status, requestedStatus);
  if (!check.ok) return bad(check.reason ?? "That transition is not allowed.", 409, ["transition_refused"]);

  const data: Record<string, unknown> = { status: requestedStatus };
  if (["FAILED", "BLOCKED", "CANCELLED", "EXPIRED"].includes(requestedStatus)) {
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return bad(`Moving a task to ${requestedStatus} requires a reason.`, 422, ["reason_required"]);
    }
    data.failureReason = reason.slice(0, 4000);
    data.finishedAt = new Date();
  }

  const updated = await db.gridTask.update({ where: { id: task.id }, data });

  const audit = await writeGridAudit({
    action: "grid.task.transitioned",
    resource: "grid_task",
    resourceId: task.id,
    actorId: auth.session.userId,
    actorRole: auth.session.role,
    result: "ok",
    meta: { from: task.status, to: requestedStatus },
  });

  return NextResponse.json({
    success: true,
    message: `Task moved to ${updated.status}.`,
    data: { id: updated.id, status: updated.status },
    meta: {},
    errors: [],
  });
}
