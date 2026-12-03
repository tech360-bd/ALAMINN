import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, pagination, readJson, writeAudit } from "@/lib/admin-api-server";
import { CANONICAL_AGENT_ID } from "@/lib/agent/capabilities";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

const ApprovalSchema = z.object({
  taskId: z.string().trim().min(1).max(191),
  decision: z.enum(["approved", "rejected", "revision"]),
  note: z.string().trim().max(500).nullable().optional(),
}).strict();

/** GET /api/v1/admin/approvals — list pending AI approvals and decided records */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_approvals.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const status = (url.searchParams.get("status") || "pending").trim().toLowerCase();
  const { skip, take, page, pageSize } = pagination(req);

  const where =
    status === "all"
      ? {}
      : status === "pending" || status === "awaiting-approval"
        ? { task: { status: "awaiting-approval", approvalRequired: true } }
        : status === "revision" || status === "revision-requested"
          ? { OR: [{ decision: "revision" }, { task: { status: "revision-requested" } }] }
          : status === "approved" || status === "rejected"
            ? { OR: [{ decision: status }, { task: { status } }] }
            : { task: { status } };

  const [items, total, pendingTasks, pendingTotal] = await Promise.all([
    db.aiApproval.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      include: {
        task: {
          select: {
            id: true,
            workflow: true,
            objective: true,
            status: true,
            sensitivity: true,
            result: true,
            prompt: true,
            agentIdentityId: true,
            approvalRequired: true,
          },
        },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    }),
    db.aiApproval.count({ where }),
    db.aiTask.findMany({
      where: { status: "awaiting-approval", approvalRequired: true },
      include: {
        requester: { select: { id: true, name: true, email: true } },
        approvals: { include: { reviewer: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(take, 50),
      skip: status === "pending" || status === "awaiting-approval" ? skip : 0,
    }),
    db.aiTask.count({
      where: { status: "awaiting-approval", approvalRequired: true },
    }),
  ]);
  const effectiveTotal =
    status === "pending" || status === "awaiting-approval"
      ? Math.max(total, pendingTotal)
      : total;
  return ok(
    { approvals: items, pendingTasks },
    "Approvals loaded.",
    {
      total: effectiveTotal,
      page,
      pageSize,
      count: items.length,
      pendingCount: pendingTotal,
    },
  );
}

/** POST /api/v1/admin/approvals — decide (approve/reject/revision) on a task */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_approvals.decide");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = ApprovalSchema.safeParse(body);
  if (!parsed.success) return fail("taskId, a valid decision, and an optional bounded note are required.", ["invalid_request"]);
  const { taskId, decision, note } = parsed.data;

  try {
    const task = await db.aiTask.findUnique({
      where: { id: taskId },
      select: { id: true, status: true, approvalRequired: true, agentIdentityId: true, requesterId: true },
    });
    if (!task) return fail("Task not found.", ["not_found"], 404);
    if (task.agentIdentityId === CANONICAL_AGENT_ID && task.requesterId === guard.session.userId) {
      return fail("The requester cannot approve their own canonical Agent workflow.", ["self_approval_denied"], 403);
    }
    if (task.status !== "awaiting-approval" || !task.approvalRequired) {
      return fail("Only a task explicitly waiting for human approval can receive a decision.", ["approval_not_pending"], 409);
    }

    const newStatus = decision === "approved" ? "approved" : decision === "rejected" ? "rejected" : "revision-requested";
    const approval = await db.$transaction(async (tx) => {
      // Conditional transition makes approval one-shot and ties the decision to
      // the immutable task state currently presented to the reviewer.
      const transitioned = await tx.aiTask.updateMany({
        where: {
          id: taskId,
          status: "awaiting-approval",
          approvalRequired: true,
          ...(task.agentIdentityId === CANONICAL_AGENT_ID ? { approvals: { none: {} } } : {}),
        },
        data: { status: newStatus, reviewerId: guard.session.userId },
      });
      if (transitioned.count !== 1) return null;
      return tx.aiApproval.create({
        data: {
          taskId,
          reviewerId: guard.session.userId,
          decision,
          note: note || null,
        },
      });
    });
    if (!approval) return fail("This task has already received a decision or changed state.", ["approval_conflict"], 409);

    await writeAudit(guard.session, "ai_approval.decide", "AiApproval", approval.id, { taskId, decision });
    return ok(approval, `Approval ${decision}.`, {}, 201);
  } catch (e) {
    return fail("Failed to record approval.", [serverErrorId(e, "v1/admin/approvals")], 500);
  }
}
