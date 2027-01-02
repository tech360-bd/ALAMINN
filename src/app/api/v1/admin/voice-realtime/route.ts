import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, fail, ok, writeAudit } from "@/lib/admin-api-server";
import { runCanonicalAgentTurn } from "@/lib/agent/runtime";
import { db } from "@/lib/db";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import {
  appendAiConversationMessage,
  aiConversationRequestHash,
  claimAiConversationExecution,
  loadAiConversationContext,
  resolveAiConversation,
} from "@/lib/ai/conversation-persistence";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SWITCH = "voice.realtime.enabled";
const SESSION_ACTION = "voice.realtime.session";

const INSTRUCTIONS =
  "You are the voice of the ALAMINN assistant. Speak Bangladeshi Bangla or English, following the speaker, including mixed speech. " +
  "This realtime provider session does not have a callback to the canonical ask_alaminn route. Answer general questions directly without claiming access to private owner records or performing external actions. " +
  "If a question requires private account data or an unavailable tool, say that limitation clearly. Never claim an action was performed.";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("session"), sdp: z.string().min(10).max(100_000), conversationId: z.string().trim().min(1).max(191).optional() }),
  z.object({ action: z.literal("ask"), question: z.string().min(1).max(2000), conversationId: z.string().trim().min(1).max(191).optional(), idempotencyKey: z.string().trim().min(1).max(128).optional() }),
  z.object({ action: z.literal("switch"), enabled: z.boolean() }),
]);

const limit = (name: string, fallback: number) => {
  const raw = process.env[name]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

async function status(userId: string) {
  const since = new Date(Date.now() - 86_400_000);
  const where = { action: SESSION_ACTION, createdAt: { gte: since } };
  const [setting, mine, total] = await Promise.all([
    db.setting.findUnique({ where: { key: SWITCH } }),
    db.auditLog.count({ where: { ...where, actorId: userId } }),
    db.auditLog.count({ where }),
  ]);
  return {
    configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    enabled: setting?.value === "true",
    used: { mine, total },
    limits: {
      perUser: limit("OPENAI_REALTIME_DAILY_PER_USER", 10),
      total: limit("OPENAI_REALTIME_DAILY_TOTAL", 30),
      seconds: limit("OPENAI_REALTIME_MAX_SECONDS", 300),
    },
  };
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  return ok(await status(guard.session.userId));
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  const { session } = guard;
  if (!checkAdminRateLimit(`voice-realtime:${session.userId}`, 30, 60_000).allowed) {
    return fail("Rate limit exceeded.", ["rate_limited"], 429);
  }
  const parsed = Body.safeParse(await readBoundedJsonOrThrow(req, 120_000).catch(() => null));
  if (!parsed.success) return fail("Invalid request.", ["invalid_request"], 400);
  const body = parsed.data;

  if (body.action === "switch") {
    const admin = await requirePermission(req, "integration_settings.update");
    if (admin.denied) return admin.response;
    const value = String(body.enabled);
    await db.setting.upsert({ where: { key: SWITCH }, update: { value }, create: { key: SWITCH, value } });
    await writeAudit(session, "voice.realtime.switch", "Setting", SWITCH, { enabled: body.enabled });
    return ok(await status(session.userId));
  }

  const state = await status(session.userId);
  if (!state.enabled || !state.configured) return fail("Realtime voice is off.", ["voice_disabled"], 403);
  const stopState = await isEmergencyStopActive();
  if (stopState.halted) return fail("Emergency Execution Stop is active.", ["emergency_stop_active"], 423);

  let conversationId: string;
  try {
    const resolved = await resolveAiConversation({
      userId: session.userId,
      conversationId: body.conversationId,
      title: "Alamin AI Realtime Voice",
      capability: "general",
    });
    conversationId = resolved.conversationId;
  } catch {
    return fail("Conversation not found or unavailable.", ["conversation_not_found"], 404);
  }

  if (body.action === "ask") {
    // Same runtime, role, permissions, server-owned history and execution
    // ledger as text chat. A retry with the same key never calls the model again.
    let executionId: string | null = null;
    try {
      const identity = await ensureCanonicalAgentIdentity();
      if (identity.status !== "active") throw new Error("Canonical Agent is disabled");
      const requestHash = aiConversationRequestHash({
        conversationId,
        message: body.question,
        capability: "general",
        provider: "auto",
      });
      const claim = await claimAiConversationExecution({
        userId: session.userId,
        conversationId,
        agentIdentityId: identity.id,
        capability: "general",
        idempotencyKey: body.idempotencyKey ?? randomUUID(),
        requestHash,
        requestedProvider: "auto",
      });
      if (claim.kind === "conflict") {
        return fail("Idempotency key was already used for a different voice question.", ["idempotency_conflict"], 409);
      }
      if (claim.kind === "duplicate") {
        return fail("This voice question was already submitted; no second agent request was made.", ["duplicate_request"], 409);
      }
      executionId = claim.executionId;
      const claimedExecutionId = claim.executionId;
      const transition = async (status: "validated" | "running" | "succeeded" | "failed", errorCode?: string) => {
        const updated = await db.agentExecution.updateMany({
          where: { id: claimedExecutionId, userId: session.userId },
          data: {
            status,
            ...(status === "succeeded" || status === "failed" ? { finishedAt: new Date() } : {}),
            ...(errorCode ? { errorCode } : {}),
          },
        });
        if (updated.count !== 1) throw new Error("Execution ledger update failed");
      };
      await transition("validated");
      const priorContext = await loadAiConversationContext(conversationId, { userId: session.userId });
      await appendAiConversationMessage({
        conversationId,
        userId: session.userId,
        executionId,
        role: "user",
        content: body.question,
      });
      await transition("running");
      const result = await runCanonicalAgentTurn({
        userId: session.userId,
        role: session.role,
        capability: "general",
        history: priorContext.messages,
        contextSummary: priorContext.summary,
        message: body.question,
        preferredProvider: "auto",
        signal: req.signal,
      });
      const answer = result.content.slice(0, 4000);
      await appendAiConversationMessage({
        conversationId,
        userId: session.userId,
        executionId,
        role: "assistant",
        content: answer,
        provider: result.providerUsed,
        model: result.modelUsed,
      });
      await transition("succeeded");
      return ok({ answer, conversationId, executionId });
    } catch (error) {
      if (executionId) {
        await db.agentExecution.updateMany({
          where: { id: executionId, userId: session.userId },
          data: {
            status: "failed",
            finishedAt: new Date(),
            errorCode: (error as { code?: string })?.code ?? "agent_unavailable",
          },
        }).catch(() => {});
      }
      const code = (error as { code?: string })?.code === "EMERGENCY_STOP_ACTIVE" ? "emergency_stop_active" : "agent_unavailable";
      return fail(code === "emergency_stop_active" ? "Emergency Execution Stop is active." : "The agent could not answer or persist the turn.", [code], code === "emergency_stop_active" ? 423 : 503);
    }
  }

  if (state.used.mine >= state.limits.perUser || state.used.total >= state.limits.total) {
    return fail("Daily voice limit reached.", ["voice_quota"], 429);
  }
  // Counted before calling OpenAI, so failed attempts cannot be retried without limit.
  await writeAudit(session, SESSION_ACTION, "Voice");

  const form = new FormData();
  form.set("sdp", body.sdp);
  form.set(
    "session",
    JSON.stringify({
      type: "realtime",
      model: process.env.OPENAI_REALTIME_MODEL?.trim() || "gpt-realtime-2.1-mini",
      instructions: INSTRUCTIONS,
      audio: {
        input: {
          transcription: { model: process.env.OPENAI_REALTIME_TRANSCRIBE_MODEL?.trim() || "gpt-4o-mini-transcribe" },
        },
        output: { voice: process.env.OPENAI_REALTIME_VOICE?.trim() || "marin" },
      },
      tools: [],
    }),
  );
  try {
    const res = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`,
        "OpenAI-Safety-Identifier": createHash("sha256").update(session.userId).digest("hex"),
      },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return fail("Voice provider refused the session.", ["provider_error"], 502);
    return new NextResponse(await res.text(), {
      headers: {
        "Content-Type": "application/sdp",
        "Cache-Control": "no-store",
        "X-Alamin-Conversation-Id": conversationId,
      },
    });
  } catch {
    return fail("Voice provider is unreachable.", ["provider_unavailable"], 503);
  }
}
