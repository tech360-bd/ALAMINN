/**
 * GET /api/v1/higher-study/proposal/review/[id]
 * POST /api/v1/higher-study/proposal/review/[id]
 * =================================================
 * Admin detail + decision endpoint for an individual SOP / research-
 * proposal draft task.
 *
 *  - GET:    full AiTask row (prompt, result, requester). Requires
 *            `ai_approvals.view`.
 *  - POST:   { decision: "approved" | "rejected" | "revision",
 *              note?: string }
 *            Creates an AiApproval + flips the task status, in a
 *            single `db.$transaction`. Requires `ai_approvals.decide`.
 *            Audit-logs the decision.
 *
 * Decision → status mapping matches /api/v1/ai/approvals:
 *   approved  → "approved"
 *   rejected  → "rejected"
 *   revision  → "revision-requested"
 */
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { CANONICAL_AGENT_ID } from "@/lib/agent/capabilities";
import { requirePermission } from "@/lib/auth";
import { ok, fail, writeAudit } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const DECISION_STATUS: Record<string, string> = {
  approved: "approved",
  rejected: "rejected",
  revision: "revision-requested",
};
const REVIEW_WORKFLOWS = ["sop-draft", "research-proposal-draft"] as const;
const ReviewDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected", "revision"]),
  note: z.string().trim().max(500).nullable().optional(),
}).strict();

// ─── GET: full task details ───────────────────────────────────────
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_approvals.view");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  try {
    const task = await db.aiTask.findUnique({
      where: { id },
      include: {
        requester: { select: { id: true, name: true, email: true } },
        approvals: {
          orderBy: { createdAt: "desc" },
          take: 10,
          include: { reviewer: { select: { name: true, email: true } } },
        },
      },
    });
    if (!task) return fail("Task not found.", ["not_found"], 404);
    if (!REVIEW_WORKFLOWS.includes(task.workflow as (typeof REVIEW_WORKFLOWS)[number])) {
      return fail("Task is not a SOP/proposal draft.", ["wrong_workflow"], 400);
    }
    return ok(task, "Task fetched.");
  } catch (e) {
    console.error("[proposal/review/[id]] GET error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}

// ─── POST: record decision + update task status (transactional) ───
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "ai_approvals.decide");
  if (guard.denied) return guard.response;
  const reviewer = guard.session;

  const { id } = await ctx.params;

  try {
    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    const parsed = ReviewDecisionSchema.safeParse(body);
    if (!parsed.success) return fail("Invalid review decision.", ["invalid_request"], 422);
    const { decision } = parsed.data;
    const note = parsed.data.note || null;

    const existing = await db.aiTask.findUnique({ where: { id } });
    if (!existing) return fail("Task not found.", ["not_found"], 404);
    if (!REVIEW_WORKFLOWS.includes(existing.workflow as (typeof REVIEW_WORKFLOWS)[number])) {
      return fail("Task is not a SOP/proposal draft.", ["wrong_workflow"], 400);
    }
    if (existing.agentIdentityId === CANONICAL_AGENT_ID && existing.requesterId === reviewer.userId) {
      return fail("The requester cannot approve their own canonical Agent workflow.", ["self_approval_denied"], 403);
    }
    if (existing.status !== "awaiting-approval" || !existing.approvalRequired) {
      return fail("Only a task explicitly waiting for human approval can receive a decision.", ["approval_not_pending"], 409);
    }

    const newStatus = DECISION_STATUS[decision];

    // Move the task and create its decision record atomically. The conditional
    // status update makes this endpoint one-shot even when reviewers race.
    const outcome = await db.$transaction(async (tx) => {
      const transitioned = await tx.aiTask.updateMany({
        where: {
          id,
          workflow: { in: [...REVIEW_WORKFLOWS] },
          status: "awaiting-approval",
          approvalRequired: true,
          ...(existing.agentIdentityId === CANONICAL_AGENT_ID ? { approvals: { none: {} } } : {}),
        },
        data: { status: newStatus, reviewerId: reviewer.userId },
      });
      if (transitioned.count !== 1) return null;
      const approval = await tx.aiApproval.create({
        data: { taskId: id, reviewerId: reviewer.userId, decision, note },
      });
      const updatedTask = await tx.aiTask.findUnique({ where: { id } });
      return updatedTask ? { updatedTask, approval } : null;
    });
    if (!outcome) return fail("This task has already received a decision or changed state.", ["approval_conflict"], 409);
    const { updatedTask, approval } = outcome;

    // Audit log (best-effort — never throws the request)
    await writeAudit(reviewer, `proposal_review.${decision}`, "ai-task", id, {
      workflow: existing.workflow,
      previousStatus: existing.status,
      newStatus,
      approvalId: approval.id,
      reviewerEmail: reviewer.email,
    }).catch(() => null);

    return ok(
      {
        id: updatedTask.id,
        workflow: updatedTask.workflow,
        status: updatedTask.status,
        decision,
        approvalId: approval.id,
        reviewedAt: new Date().toISOString(),
        reviewedBy: reviewer.email,
      },
      `Task ${decision}.`,
    );
  } catch (e) {
    console.error("[proposal/review/[id]] POST error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}
