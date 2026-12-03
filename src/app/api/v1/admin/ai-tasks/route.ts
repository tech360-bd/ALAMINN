import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, pagination, readJson, writeAudit } from "@/lib/admin-api-server";
import { enqueueAgentWorkflowJob } from "@/lib/agent/workflow-queue";
import { parseAiTaskCreateInput } from "@/lib/ai/task-input";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/ai-tasks — list AI tasks */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const workflow = url.searchParams.get("workflow");
  const { skip, take, page, pageSize } = pagination(req);
  const where: Record<string, unknown> = {};
  if (status && status !== "all") where.status = status;
  if (workflow && workflow !== "all") where.workflow = workflow;
  const [items, total] = await Promise.all([
    db.aiTask.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      include: {
        requester: { select: { id: true, name: true, email: true } },
        approvals: { include: { reviewer: { select: { id: true, name: true } } } },
      },
    }),
    db.aiTask.count({ where }),
  ]);
  return ok(items, "AI tasks loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}

/** POST /api/v1/admin/ai-tasks — create a draft or enqueue durable background generation. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = parseAiTaskCreateInput(body);
  if (!parsed.ok) return fail("AI task validation failed.", parsed.errors, 422);
  const input = parsed.value;
  try {
    const created = await db.$transaction(async (tx) => {
      const task = await tx.aiTask.create({
        data: {
          requesterId: guard.session.userId,
          workflow: input.workflow,
          project: input.project,
          objective: input.objective,
          prompt: input.prompt,
          sensitivity: input.sensitivity,
          outputFormat: input.outputFormat,
          approvalRequired: input.approvalRequired,
          deadline: input.deadline,
          status: input.executeNow ? "queued" : "draft",
        },
      });
      const job = input.executeNow ? await enqueueAgentWorkflowJob(tx, {
        taskId: task.id,
        requestedProvider: input.preferredProvider,
        requestedModel: input.preferredModel,
        requestedTier: input.tier,
      }) : null;
      return { task, job };
    });
    await writeAudit(guard.session, "ai_task.create", "AiTask", created.task.id, {
      workflow: created.task.workflow,
      executeNow: input.executeNow,
      jobId: created.job?.id,
    });

    if (created.job) {
      return ok(created.task, "AI task queued for durable background generation.", { jobId: created.job.id }, 202);
    }
    return ok(created.task, "AI task created as a draft.", {}, 201);
  } catch {
    return fail("Failed to create AI task.", ["task_persistence_failed"], 503);
  }
}
