import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, fail, ok, writeAudit } from "@/lib/admin-api-server";
import { runCanonicalAgentTurn } from "@/lib/agent/runtime";
import { db } from "@/lib/db";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SWITCH = "voice.realtime.enabled";
const SESSION_ACTION = "voice.realtime.session";

const INSTRUCTIONS =
  "You are the voice of the ALAMINN assistant. Speak Bangladeshi Bangla or English, following the speaker, including mixed speech. " +
  "For any question or request, call ask_alaminn and answer only from its result. If it fails, say so. Never claim an action was performed.";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("session"), sdp: z.string().min(10).max(100_000) }),
  z.object({ action: z.literal("ask"), question: z.string().min(1).max(2000) }),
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

  if (body.action === "ask") {
    // Same runtime, role and permissions as text chat.
    try {
      const result = await runCanonicalAgentTurn({
        userId: session.userId,
        role: session.role,
        capability: "general",
        history: [],
        message: body.question,
        preferredProvider: "auto",
        signal: req.signal,
      });
      return ok({ answer: result.content.slice(0, 4000) });
    } catch {
      return fail("The agent could not answer.", ["agent_unavailable"], 503);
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
      tools: [
        {
          type: "function",
          name: "ask_alaminn",
          description: "Ask the ALAMINN agent.",
          parameters: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
        },
      ],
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
      headers: { "Content-Type": "application/sdp", "Cache-Control": "no-store" },
    });
  } catch {
    return fail("Voice provider is unreachable.", ["provider_unavailable"], 503);
  }
}
