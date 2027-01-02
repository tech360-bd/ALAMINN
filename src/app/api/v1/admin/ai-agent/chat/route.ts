import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { AgentPermissionError, runDashboardAgentChat } from "@/lib/ai/free-router";
import { DASHBOARD_AGENT_BY_ID, resolveDashboardAgent } from "@/lib/ai/dashboard-agents";
import type { FreeProviderId, ModelSpeedTier } from "@/lib/ai/free-providers";
import { serverErrorId } from "@/lib/http/safe-error";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import { aiConversationRequestHash, deleteAiConversation } from "@/lib/ai/conversation-persistence";
import {
  appendDashboardAgentMessage,
  countDashboardAgentMessages,
  DASHBOARD_AGENT_MAX_MESSAGES,
  loadDashboardAgentHistory,
  resolveDashboardAgentConversation,
} from "@/lib/ai/dashboard-agent-chat-session";

export const dynamic = "force-dynamic";

const ChatBodySchema = z.object({
  agentId: z.string().max(80).optional(),
  pathname: z.string().max(200).optional(),
  message: z.string().min(1, "Message is required").max(8000),
  // Accepted for backward compatibility but NEVER trusted. Server owns history.
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(12000),
      })
    )
    .max(16)
    .optional(),
  conversationId: z.string().max(191).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  preferredProvider: z.string().max(40).optional(),
  preferredModel: z.string().max(120).optional(),
  tier: z.enum(["auto", "fast", "flagship", "reasoning"]).optional(),
  bypassCache: z.boolean().optional(),
});

function isUniqueConflict(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "P2002";
}

async function findExecution(userId: string, idempotencyKey: string) {
  return db.agentExecution.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    select: { id: true, requestHash: true, status: true },
  });
}

async function markExecutionFinished(executionId: string, status: "succeeded" | "failed", errorCode?: string): Promise<void> {
  await db.agentExecution.updateMany({
    where: { id: executionId },
    data: {
      status,
      finishedAt: new Date(),
      ...(errorCode ? { errorCode } : {}),
    },
  });
}

/**
 * POST /api/v1/admin/ai-agent/chat
 * Runs a dashboard Agent with server-owned, owner-scoped conversation history.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "dashboard.view");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`ai-chat:${guard.session.userId}`, 30, 60_000);
  if (!rl.allowed) {
    return fail(`Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`, ["rate_limited"], 429);
  }

  const rawBody = await readJson(req);
  if (!rawBody) return fail("Invalid JSON body.");

  const parsed = ChatBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return fail(
      "Invalid chat payload.",
      parsed.error.issues.map((i) => i.message),
      400
    );
  }

  const data = parsed.data;
  void data.history; // never trust client-supplied history

  const targetAgent =
    (data.agentId && DASHBOARD_AGENT_BY_ID[data.agentId]) ||
    resolveDashboardAgent(data.pathname || "/admin");

  if (!hasPermission(guard.session.role, targetAgent.requiredPermission)) {
    return fail(
      `Forbidden — missing permission: ${targetAgent.requiredPermission}`,
      ["insufficient_permissions"],
      403
    );
  }

  let conversationId: string;
  try {
    const resolved = await resolveDashboardAgentConversation({
      userId: guard.session.userId,
      agentId: targetAgent.id,
      requestedConversationId: data.conversationId,
    });
    conversationId = resolved.conversationId;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "conversation_not_found") {
      return fail("Conversation not found.", ["conversation_not_found"], 404);
    }
    return fail(
      "Unable to resolve conversation.",
      [serverErrorId(e, "v1/admin/ai-agent/chat.resolve")],
      500
    );
  }

  const idempotencyKey = data.idempotencyKey ?? randomUUID();
  const requestedProvider = resolveChatProvider(data.preferredProvider);
  const requestedModel = data.preferredModel?.trim() ?? "";
  const requestHash = aiConversationRequestHash({
    conversationId,
    message: data.message,
    capability: "general",
    provider: requestedProvider,
    model: requestedModel,
  });

  const previousExecution = await findExecution(guard.session.userId, idempotencyKey);
  if (previousExecution) {
    if (previousExecution.requestHash !== requestHash) {
      return fail("Idempotency key was already used for a different request.", ["idempotency_conflict"], 409);
    }
    return fail("This chat turn was already submitted; no second provider request was made.", ["duplicate_request"], 409);
  }

  let identity;
  try {
    identity = await ensureCanonicalAgentIdentity();
  } catch {
    return fail("Canonical Agent is unavailable.", ["agent_unavailable"], 503);
  }

  let executionId: string;
  try {
    const execution = await db.agentExecution.create({
      data: {
        id: randomUUID(),
        userId: guard.session.userId,
        conversationId,
        agentIdentityId: identity.id,
        capability: "general",
        idempotencyKey,
        requestHash,
        status: "accepted",
        requestedProvider,
        requestedModel: requestedModel || null,
      },
      select: { id: true },
    });
    executionId = execution.id;
  } catch (error) {
    if (isUniqueConflict(error)) {
      const raced = await findExecution(guard.session.userId, idempotencyKey);
      if (raced?.requestHash === requestHash) {
        return fail("This chat turn was already submitted; no second provider request was made.", ["duplicate_request"], 409);
      }
      if (raced) return fail("Idempotency key was already used for a different request.", ["idempotency_conflict"], 409);
    }
    return fail("Unable to record Agent execution.", ["execution_persistence_failed"], 503);
  }

  try {
    await db.agentExecution.updateMany({
      where: { id: executionId, status: "accepted" },
      data: { status: "validated" },
    });

    const count = await countDashboardAgentMessages(conversationId, guard.session.userId);
    if (count >= DASHBOARD_AGENT_MAX_MESSAGES) {
      await markExecutionFinished(executionId, "failed", "conversation_limit_reached");
      return fail(
        "This agent conversation has reached its message limit.",
        ["conversation_limit_reached"],
        429
      );
    }

    // A database failure must not silently turn into an empty-context turn.
    const serverHistory = await loadDashboardAgentHistory(conversationId, guard.session.userId);

    await appendDashboardAgentMessage({
      conversationId,
      userId: guard.session.userId,
      executionId,
      role: "user",
      content: data.message,
    });
    await db.agentExecution.updateMany({
      where: { id: executionId, status: "validated" },
      data: { status: "running" },
    });

    const result = await runDashboardAgentChat({
      session: guard.session,
      agentId: targetAgent.id,
      pathname: data.pathname,
      message: data.message,
      history: serverHistory,
      preferredProvider: (data.preferredProvider || undefined) as FreeProviderId | "auto" | undefined,
      preferredModel: data.preferredModel,
      tier: (data.tier || "auto") as ModelSpeedTier | "auto",
      bypassCache: data.bypassCache,
      signal: req.signal,
    });

    await appendDashboardAgentMessage({
      conversationId,
      userId: guard.session.userId,
      executionId,
      role: "assistant",
      content: result.content,
      provider: result.providerUsed,
      model: result.modelUsed,
    });
    await markExecutionFinished(executionId, "succeeded");

    await writeAudit(
      guard.session,
      "dashboard_ai_agent.chat",
      "DashboardAiAgent",
      result.agent.id,
      {
        route: result.agent.route,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        cached: result.cached,
        latencyMs: result.latencyMs,
        toolsExecuted: result.toolTraces.map((t) => t.tool),
        conversationId,
        executionId,
      }
    );

    return ok({ ...result, conversationId, executionId }, "Dashboard AI Agent responded.");
  } catch (e) {
    await markExecutionFinished(executionId, "failed", "agent_request_failed").catch(() => {});
    if (e instanceof AgentPermissionError) {
      return fail(e.message, ["insufficient_permissions"], 403);
    }
    if ((e as { code?: string })?.code === "EMERGENCY_STOP_ACTIVE") {
      return fail("Emergency Execution Stop is active.", ["emergency_stop_active"], 423);
    }
    return fail(
      "Dashboard AI Agent failed to process or persist message.",
      [serverErrorId(e, "v1/admin/ai-agent/chat")],
      500
    );
  }
}

/** Delete the owner's server-side dashboard conversation, not just local state. */
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;
  const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim();
  const agentId = req.nextUrl.searchParams.get("agentId")?.trim();
  if (!agentId) return fail("agentId is required.", ["invalid_request"], 400);
  const targetAgent = DASHBOARD_AGENT_BY_ID[agentId] ?? resolveDashboardAgent(agentId);
  if (!hasPermission(guard.session.role, targetAgent.requiredPermission)) {
    return fail("Forbidden — missing permission for this Agent.", ["insufficient_permissions"], 403);
  }
  try {
    const resolved = await resolveDashboardAgentConversation({
      userId: guard.session.userId,
      agentId: targetAgent.id,
      requestedConversationId: conversationId || null,
    });
    const deleted = await deleteAiConversation({ conversationId: resolved.conversationId, userId: guard.session.userId });
    if (!deleted) return fail("Conversation could not be deleted.", ["conversation_persistence_failed"], 503);
    return ok({ deleted: true, conversationId: resolved.conversationId }, "Dashboard conversation deleted.");
  } catch {
    return fail("Conversation not found or could not be deleted.", ["conversation_not_found"], 404);
  }
}
