import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { db } from "@/lib/db";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import { enqueueAgentWorkflowJob } from "@/lib/agent/workflow-queue";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { isAgentCapability } from "@/lib/agent/capabilities";
import { isCanonicalAgentWorkflow } from "@/lib/agent/workflows";

export const dynamic = "force-dynamic";

const CreateWorkflowSchema = z.object({
  conversationId: z.string().trim().min(1).max(191),
  workflow: z.string().trim().min(1).max(80),
  objective: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(8_000),
  provider: z.string().max(60).optional(),
  model: z.string().max(120).optional(),
}).strict();

function fail(message: string, errors: string[], status = 400, data: unknown = null) {
  return NextResponse.json({ success: false, message, data, meta: {}, errors }, { status });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  let body: unknown;
  try { body = await readBoundedJsonOrThrow(req); } catch { return fail("Invalid JSON.", ["invalid_json"]); }
  const parsed = CreateWorkflowSchema.safeParse(body);
  if (!parsed.success) return fail("Invalid workflow request.", ["invalid_request"]);

  const conversation = await db.aiChatConversation.findFirst({
    where: { id: parsed.data.conversationId, userId: guard.session.userId },
    select: { id: true, capability: true },
  });
  if (!conversation) return fail("Conversation not found.", ["not_found"], 404);
  const capability = isAgentCapability(conversation.capability) ? conversation.capability : "general";
  if (!isCanonicalAgentWorkflow(parsed.data.workflow, capability)) {
    return fail("This workflow is not available for the conversation's Agent capability.", ["workflow_not_allowed"], 403);
  }

  let identity;
  try { identity = await ensureCanonicalAgentIdentity(); } catch {
    return fail("Canonical Agent is unavailable.", ["agent_unavailable"], 503);
  }

  const queued = await db.$transaction(async (tx) => {
    const linked = await tx.aiChatConversation.updateMany({
      where: { id: conversation.id, userId: guard.session.userId },
      data: { agentIdentityId: identity.id, capability, updatedAt: new Date() },
    });
    if (linked.count !== 1) throw new Error("conversation_not_found");
    const task = await tx.aiTask.create({
      data: {
        requesterId: guard.session.userId,
        workflow: parsed.data.workflow,
        objective: parsed.data.objective,
        prompt: parsed.data.prompt,
        sensitivity: "internal",
        outputFormat: "markdown",
        approvalRequired: true,
        status: "queued",
        agentIdentityId: identity.id,
        capability,
        conversationId: conversation.id,
      },
    });
    const job = await enqueueAgentWorkflowJob(tx, {
      taskId: task.id,
      requestedProvider: resolveChatProvider(parsed.data.provider),
      requestedModel: parsed.data.model?.trim(),
    });
    return { task, job };
  }).catch(() => null);
  if (!queued) return fail("Unable to persist the canonical Agent workflow.", ["workflow_persistence_failed"], 503);

  await writeAudit(guard.session, "agent.workflow_created", "AiTask", queued.task.id, {
    workflow: queued.task.workflow,
    capability,
    conversationId: conversation.id,
    approvalRequired: true,
    jobId: queued.job.id,
  });

  return NextResponse.json({
    success: true,
    message: "Workflow draft queued for background generation. Any generated result will remain pending human review; no message will be sent or content published.",
    data: {
      jobId: queued.job.id,
      task: {
        id: queued.task.id,
        workflow: queued.task.workflow,
        objective: queued.task.objective,
        capability: queued.task.capability,
        status: queued.task.status,
        approvalRequired: queued.task.approvalRequired,
        result: queued.task.result,
        createdAt: queued.task.createdAt,
        completedAt: queued.task.completedAt,
      },
    },
    meta: {},
    errors: [],
  }, { status: 202 });
}
