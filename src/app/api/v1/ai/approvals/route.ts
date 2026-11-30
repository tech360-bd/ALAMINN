import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { CANONICAL_AGENT_ID } from "@/lib/agent/capabilities";
import { createHash } from "crypto";
import { requirePermission } from "@/lib/auth";
import { sendTransactional } from "@/lib/email";
import { env } from "@/lib/env";
import { clientIp } from "@/lib/auth/ratelimit";

export const dynamic = "force-dynamic";

// ─── JSON envelope helpers ──────────────────────────────────────
function ok(data: unknown, message = "OK", meta: Record<string, unknown> = {}) {
  return NextResponse.json({ success: true, message, data, meta, errors: [] });
}
function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

// ─── Decision → status mapping ──────────────────────────────────
const DECISION_STATUS: Record<string, string> = {
  approved: "approved",
  rejected: "rejected",
  revision: "revision-requested",
};

const DecisionSchema = z.object({
  taskId: z.string().trim().min(1).max(191),
  action: z.enum(["approved", "rejected", "revision"]).optional(),
  decision: z.enum(["approved", "rejected", "revision"]).optional(),
  note: z.string().trim().max(500).nullable().optional(),
}).strict().refine((value) =>
  (value.action !== undefined || value.decision !== undefined) &&
  (value.action === undefined || value.decision === undefined || value.action === value.decision),
);

// ─── GET: List pending approvals (requires ai_approvals.view) ────
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_approvals.view");
  if (guard.denied) {
    return NextResponse.json(
      { success: false, message: "Authentication required.", data: null, meta: {}, errors: ["unauthenticated"] },
      { status: guard.response.status }
    );
  }

  try {
    const tasks = await db.aiTask.findMany({
      where: { status: "awaiting-approval", approvalRequired: true },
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
    return NextResponse.json({ success: true, message: "Approvals fetched.", data: { tasks: data }, meta: { count: data.length }, errors: [] });
  } catch (e) {
    console.error("[ai/approvals] GET error", e);
    return NextResponse.json({ success: false, message: "Internal error.", data: null, meta: {}, errors: ["server_error"] }, { status: 500 });
  }
}

// ─── POST handler ───────────────────────────────────────────────
export async function POST(req: NextRequest) {
  // ─── AUTHORIZATION: requires ai_approvals.decide ───────────────
  const guard = await requirePermission(req, "ai_approvals.decide");
  if (guard.denied) {
    return NextResponse.json(
      { success: false, message: guard.response.status === 401 ? "Authentication required." : "Insufficient permissions.", data: null, meta: {}, errors: [guard.response.status === 401 ? "unauthenticated" : "forbidden"] },
      { status: guard.response.status }
    );
  }
  const reviewerUser = guard.session;

  try {
    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    const parsed = DecisionSchema.safeParse(body);
    if (!parsed.success) return fail("Validation failed.", ["invalid_request"], 422);
    const taskId = parsed.data.taskId;
    // Support both `action` and `decision` fields for existing clients.
    const decision = parsed.data.action ?? parsed.data.decision!;
    const note = parsed.data.note || null;

    // Find the task and ensure a human decision is currently due.
    const task = await db.aiTask.findUnique({ where: { id: taskId } });
    if (!task) return fail("Task not found.", ["task_not_found"], 404);
    if (task.agentIdentityId === CANONICAL_AGENT_ID && task.requesterId === reviewerUser.userId) {
      return fail("The requester cannot approve their own canonical Agent workflow.", ["self_approval_denied"], 403);
    }
    if (task.status !== "awaiting-approval" || !task.approvalRequired) {
      return fail("Only a task explicitly waiting for human approval can receive a decision.", ["approval_not_pending"], 409);
    }

    const newStatus = DECISION_STATUS[decision];
    const outcome = await db.$transaction(async (tx) => {
      const transitioned = await tx.aiTask.updateMany({
        where: {
          id: taskId,
          status: "awaiting-approval",
          approvalRequired: true,
          ...(task.agentIdentityId === CANONICAL_AGENT_ID ? { approvals: { none: {} } } : {}),
        },
        data: { status: newStatus, reviewerId: reviewerUser.userId },
      });
      if (transitioned.count !== 1) return null;
      const approval = await tx.aiApproval.create({
        data: {
          taskId,
          reviewerId: reviewerUser.userId,
          decision,
          note,
        },
      });
      const updatedTask = await tx.aiTask.findUnique({ where: { id: taskId } });
      return updatedTask ? { updatedTask, approval } : null;
    });
    if (!outcome) return fail("This task has already received a decision or changed state.", ["approval_conflict"], 409);
    const { updatedTask, approval } = outcome;

    // Audit log
    const ip = clientIp(req);
    const hash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    await db.auditLog.create({
      data: {
        actorId: reviewerUser.userId,
        action: `ai-task.${decision}`,
        resource: "ai-task",
        resourceId: taskId,
        meta: JSON.stringify({ approvalId: approval.id, decision, previousStatus: task.status, newStatus, reviewerEmail: reviewerUser.email }),
        ipHash: hash,
      },
    });

    // Notify the task requester of the decision (approved/rejected/revision).
    // Email failure is logged but never crashes the approval action.
    if (task.requesterId) {
      const requester = await db.user.findUnique({
        where: { id: task.requesterId },
        select: { email: true, name: true },
      });
      if (requester) {
        await sendTransactional(
          "aiTaskCompleted",
          {
            workflow: task.workflow,
            objective: task.objective,
            reviewUrl: `${env().siteUrl}/#staff`,
          },
          {
            to: requester.email,
            ipHash: hash,
            triggeredBy: `ai-task.${decision}`,
          }
        ).catch(() => null);
      }
    }

    return ok(
      {
        id: updatedTask.id,
        workflow: updatedTask.workflow,
        objective: updatedTask.objective,
        status: updatedTask.status,
        sensitivity: updatedTask.sensitivity,
        decision,
        reviewedAt: new Date().toISOString(),
        reviewedBy: reviewerUser.email,
      },
      `Task ${decision}.`,
      { taskId, decision }
    );
  } catch (e) {
    console.error("[ai/approvals] error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}
