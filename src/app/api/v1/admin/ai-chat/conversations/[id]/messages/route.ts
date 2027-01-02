/**
 * POST /api/v1/admin/ai-chat/conversations/[id]/messages
 *
 * Runs one owner-scoped turn through the single canonical ALAMINN Agent.
 * The existing provider gateway remains the only provider boundary. Jara may
 * invoke only the runtime's permission-gated, read-only public research tools;
 * no external side-effect adapters are exposed by this route.
 */
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit } from "@/lib/admin-api-server";
import { db } from "@/lib/db";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { isAgentCapability } from "@/lib/agent/capabilities";
import {
  isAgentExecutionStatus,
  transitionAgentExecution,
  type AgentExecutionOutcome,
  type AgentExecutionStatus,
} from "@/lib/agent/execution-state";
import { runCanonicalAgentTurn } from "@/lib/agent/runtime";
import { loadAiConversationContext } from "@/lib/ai/conversation-persistence";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };
type CanonicalAgentResult = Awaited<ReturnType<typeof runCanonicalAgentTurn>>;

const MessageSchema = z.object({
  content: z.string().trim().min(1).max(8_000),
  provider: z.string().max(60).optional(),
  model: z.string().max(120).optional(),
  capability: z.enum(["general", "maya", "jara"]).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

function fail(message: string, errors: string[], status: number) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

function isUniqueConflict(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "P2002";
}

type ExecutionClient = Pick<typeof db, "agentExecution">;

async function persistExecutionTransition(
  client: ExecutionClient,
  input: {
    id: string;
    from: AgentExecutionStatus;
    to: AgentExecutionStatus;
    outcome?: AgentExecutionOutcome;
  }
): Promise<void> {
  await transitionAgentExecution({
    executionId: input.id,
    from: input.from,
    to: input.to,
    ...(input.outcome ? { outcome: input.outcome } : {}),
    persist: async ({ executionId, expected, next, updatedAt, finishedAt, outcome }) => {
      const changed = await client.agentExecution.updateMany({
        where: { id: executionId, status: expected },
        data: {
          status: next,
          updatedAt,
          finishedAt,
          ...(outcome.providerUsed !== undefined ? { providerUsed: outcome.providerUsed } : {}),
          ...(outcome.modelUsed !== undefined ? { modelUsed: outcome.modelUsed } : {}),
          ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
        },
      });
      return changed.count;
    },
  });
}

async function markNonterminalFailed(executionId: string, errorCode: string): Promise<void> {
  try {
    const current = await db.agentExecution.findUnique({ where: { id: executionId }, select: { status: true } });
    if (!current || !isAgentExecutionStatus(current.status)) return;
    if (["succeeded", "failed", "cancelled"].includes(current.status)) return;
    await persistExecutionTransition(db, {
      id: executionId,
      from: current.status,
      to: "failed",
      outcome: { errorCode },
    });
  } catch {
    // Preserve the original failure; a failed status write is not success.
  }
}

async function findExistingExecution(userId: string, idempotencyKey: string) {
  return db.agentExecution.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    select: { id: true, requestHash: true, status: true },
  });
}

function validatedToolSources(result: CanonicalAgentResult): Array<{ title: string; url: string }> {
  const sources = new Map<string, { title: string; url: string }>();
  for (const source of result.toolTraces.flatMap((trace) => trace.sources ?? [])) {
    if (typeof source.url !== "string" || typeof source.title !== "string") continue;
    try {
      const url = new URL(source.url);
      if (url.protocol !== "https:" || url.username || url.password || sources.has(url.href)) continue;
      sources.set(url.href, { title: source.title.trim().slice(0, 180) || "Retrieved source", url: url.href.slice(0, 2_048) });
    } catch {
      // Do not persist malformed provider-supplied URLs.
    }
    if (sources.size >= 12) break;
  }
  return [...sources.values()];
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  const conversation = await db.aiChatConversation.findFirst({
    where: { id, userId: guard.session.userId, archived: false },
  });
  if (!conversation) {
    return fail("Conversation not found.", ["not_found"], 404);
  }

  const rate = checkAdminRateLimit(`canonical-agent-chat:${guard.session.userId}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, message: "Too many requests. Please try again shortly.", data: null, meta: { retryAfterSec: rate.retryAfterSec }, errors: ["rate_limited"] },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  let raw: unknown;
  try {
    raw = await readBoundedJsonOrThrow(req);
  } catch {
    return fail("Invalid JSON.", ["invalid_json"], 400);
  }
  const parsed = MessageSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("Invalid message.", ["invalid_request"], 400);
  }

  const content = parsed.data.content;
  const capability = parsed.data.capability ?? (isAgentCapability(conversation.capability) ? conversation.capability : "general");
  const requestedProvider = resolveChatProvider(parsed.data.provider ?? conversation.provider);
  const requestedModel = (parsed.data.model ?? conversation.model).trim();
  const idempotencyKey = parsed.data.idempotencyKey ?? randomUUID();
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ conversationId: id, content, capability, requestedProvider, requestedModel }))
    .digest("hex");

  const stopState = await isEmergencyStopActive();
  if (stopState.halted) {
    return fail("Emergency Execution Stop is active.", ["emergency_stop_active"], 423);
  }

  let identity;
  try {
    identity = await ensureCanonicalAgentIdentity();
  } catch {
    return fail("Canonical Agent is unavailable.", ["agent_unavailable"], 503);
  }

  const previousExecution = await findExistingExecution(guard.session.userId, idempotencyKey);
  if (previousExecution) {
    if (previousExecution.requestHash !== requestHash) {
      return fail("Idempotency key was already used for a different request.", ["idempotency_conflict"], 409);
    }
    return NextResponse.json(
      { success: false, message: "This chat turn was already submitted; no second provider request was made.", data: { executionId: previousExecution.id, status: previousExecution.status }, meta: {}, errors: ["duplicate_request"] },
      { status: 409 }
    );
  }

  const priorContext = await loadAiConversationContext(id, { userId: guard.session.userId });
  const priorMessages = priorContext.messages;

  let execution;
  try {
    execution = await db.agentExecution.create({
      data: {
        id: randomUUID(),
        userId: guard.session.userId,
        conversationId: id,
        agentIdentityId: identity.id,
        capability,
        idempotencyKey,
        requestHash,
        status: "accepted",
        requestedProvider,
        requestedModel: requestedModel || null,
      },
      select: { id: true, status: true },
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const raced = await findExistingExecution(guard.session.userId, idempotencyKey);
      if (raced?.requestHash === requestHash) {
        return fail("This chat turn was already submitted; no second provider request was made.", ["duplicate_request"], 409);
      }
      if (raced) return fail("Idempotency key was already used for a different request.", ["idempotency_conflict"], 409);
    }
    return fail("Unable to record Agent execution.", ["execution_persistence_failed"], 503);
  }

  try {
    await persistExecutionTransition(db, { id: execution.id, from: "accepted", to: "validated" });
    const userMessage = await db.$transaction(async (tx) => {
      const linked = await tx.aiChatConversation.updateMany({
        where: { id, userId: guard.session.userId },
        data: {
          agentIdentityId: identity.id,
          capability,
          provider: requestedProvider,
          model: requestedModel,
          updatedAt: new Date(),
          ...(conversation.title === "New conversation" ? { title: content.slice(0, 70) || "New conversation" } : {}),
        },
      });
      if (linked.count !== 1) throw new Error("conversation_not_found");
      const message = await tx.aiChatMessage.create({
        data: { conversationId: id, executionId: execution.id, role: "user", content },
        select: { id: true, createdAt: true },
      });
      await persistExecutionTransition(tx, { id: execution.id, from: "validated", to: "running" });
      return message;
    });

    const encoder = new TextEncoder();
    const generationController = new AbortController();
    let cancelled = req.signal.aborted;
    const cancelGeneration = () => {
      cancelled = true;
      if (!generationController.signal.aborted) generationController.abort(new Error("cancelled_by_client"));
    };
    const onAbort = () => cancelGeneration();
    if (cancelled) cancelGeneration();
    req.signal.addEventListener("abort", onAbort, { once: true });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: string, data: Record<string, unknown>) => {
          if (cancelled) return;
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            cancelGeneration();
          }
        };

        const persistCancelledOutcome = async (result: CanonicalAgentResult | null) => {
          await db.$transaction(async (tx) => {
            await persistExecutionTransition(tx, {
              id: execution.id,
              from: "running",
              to: "cancelled",
              outcome: {
                providerUsed: result?.providerUsed ?? null,
                modelUsed: result?.modelUsed ?? null,
                errorCode: "cancelled_by_client",
              },
            });
            await tx.aiChatMessage.create({
              data: {
                conversationId: id,
                executionId: execution.id,
                role: "assistant",
                content: "",
                provider: result?.providerName ?? null,
                model: result?.modelUsed ?? null,
                error: "cancelled_by_client",
              },
            });
            await tx.aiChatConversation.updateMany({
              where: { id, userId: guard.session.userId },
              data: { updatedAt: new Date() },
            });
          });
        };

        try {
          emit("status", {
            stage: "generating",
            executionId: execution.id,
            agentId: identity.id,
            capability,
            userMessageId: userMessage.id,
          });

          let result: CanonicalAgentResult | null = null;
          let failureCode: "provider_unavailable" | "empty_output" | "emergency_stop_active" | null = null;
          if (!cancelled) {
            try {
              result = await runCanonicalAgentTurn({
                userId: guard.session.userId,
                role: guard.session.role,
                capability,
                history: priorMessages,
                contextSummary: priorContext.summary,
                message: content,
                preferredProvider: requestedProvider,
                ...(requestedModel ? { preferredModel: requestedModel } : {}),
                signal: generationController.signal,
              });
              if (!result.content.trim()) failureCode = "empty_output";
            } catch (error) {
              if (!cancelled) {
                failureCode = (error as { code?: string })?.code === "EMERGENCY_STOP_ACTIVE"
                  ? "emergency_stop_active"
                  : "provider_unavailable";
              }
            }
          }

          if (cancelled) {
            try {
              await persistCancelledOutcome(result);
            } catch {
              await markNonterminalFailed(execution.id, "execution_persistence_failed");
              emit("error", { message: "Unable to persist Agent cancellation outcome.", code: "execution_persistence_failed", executionId: execution.id });
            }
            return;
          }

          if (failureCode || !result) {
            const safeCode = failureCode ?? "provider_unavailable";
            try {
              await db.$transaction(async (tx) => {
                await persistExecutionTransition(tx, {
                  id: execution.id,
                  from: "running",
                  to: "failed",
                  outcome: { errorCode: safeCode },
                });
                await tx.aiChatMessage.create({
                  data: {
                    conversationId: id,
                    executionId: execution.id,
                    role: "assistant",
                    content: "",
                    provider: null,
                    model: null,
                    error: safeCode,
                  },
                });
                await tx.aiChatConversation.updateMany({
                  where: { id, userId: guard.session.userId },
                  data: { updatedAt: new Date() },
                });
              });
              emit("error", {
                message: safeCode === "empty_output"
                  ? "The provider returned an empty response."
                  : safeCode === "emergency_stop_active"
                    ? "Emergency Execution Stop is active. No response was produced."
                    : "AI provider is unavailable. No response was produced.",
                code: safeCode,
                executionId: execution.id,
              });
            } catch {
              await markNonterminalFailed(execution.id, "execution_persistence_failed");
              emit("error", { message: "Unable to persist Agent execution outcome.", code: "execution_persistence_failed", executionId: execution.id });
            }
            return;
          }

          const delivered = result.content;
          const toolSources = validatedToolSources(result);
          for (let offset = 0; offset < delivered.length; offset += 160) {
            if (cancelled) break;
            emit("delta", { text: delivered.slice(offset, offset + 160) });
          }

          if (cancelled) {
            try {
              await persistCancelledOutcome(result);
            } catch {
              await markNonterminalFailed(execution.id, "execution_persistence_failed");
              emit("error", { message: "Unable to persist Agent cancellation outcome.", code: "execution_persistence_failed", executionId: execution.id });
            }
            return;
          }

          try {
            await db.$transaction(async (tx) => {
              await persistExecutionTransition(tx, {
                id: execution.id,
                from: "running",
                to: "succeeded",
                outcome: {
                  providerUsed: result.providerUsed,
                  modelUsed: result.modelUsed,
                  errorCode: null,
                },
              });
              await tx.aiChatMessage.create({
                data: {
                  conversationId: id,
                  executionId: execution.id,
                  role: "assistant",
                  content: delivered,
                  provider: result.providerName,
                  model: result.modelUsed,
                  error: null,
                  ...(toolSources.length > 0 ? { toolSources } : {}),
                },
              });
              await tx.aiChatConversation.updateMany({
                where: { id, userId: guard.session.userId },
                data: { updatedAt: new Date() },
              });
            });
          } catch {
            await markNonterminalFailed(execution.id, "execution_persistence_failed");
            emit("error", { message: "Unable to persist Agent execution outcome.", code: "execution_persistence_failed", executionId: execution.id });
            return;
          }

          emit("done", {
            executionId: execution.id,
            agentId: identity.id,
            capability,
            provider: result.providerName,
            model: result.modelUsed,
            cached: result.cached,
            content: delivered,
            toolSources,
          });
        } catch {
          await markNonterminalFailed(execution.id, cancelled ? "cancelled_by_client" : "runtime_failure");
          emit("error", { message: "Agent execution did not complete.", code: cancelled ? "cancelled_by_client" : "runtime_failure", executionId: execution.id });
        } finally {
          req.signal.removeEventListener("abort", onAbort);
          try { controller.close(); } catch { /* runtime may have closed it after cancellation */ }
        }
      },
      cancel() {
        cancelGeneration();
        req.signal.removeEventListener("abort", onAbort);
      },
    });

    return new NextResponse(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch {
    await markNonterminalFailed(execution.id, "request_persistence_failed");
    return fail("Unable to persist Agent execution.", ["execution_persistence_failed"], 503);
  }
}
