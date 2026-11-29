/** Persistent admin AI chat conversations — authenticated and user-owned. */
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";

export const dynamic = "force-dynamic";

const CreateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  provider: z.string().max(60).optional(),
  model: z.string().max(120).optional(),
  capability: z.enum(["general", "maya", "jara"]).optional(),
});

function ok(data: unknown, message = "OK", status = 200) {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] }, { status });
}
function fail(message: string, errors: string[], status: number) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  const search = req.nextUrl.searchParams.get("q")?.trim().slice(0, 120) || "";
  const includeArchived = req.nextUrl.searchParams.get("archived") === "true";

  const conversations = await db.aiChatConversation.findMany({
    where: {
      userId: guard.session.userId,
      ...(includeArchived ? {} : { archived: false }),
      ...(search ? { title: { contains: search } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true, title: true, provider: true, model: true, archived: true,
      agentIdentityId: true, capability: true, createdAt: true, updatedAt: true,
    },
  });
  return ok({ conversations });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  let raw: unknown;
  try { raw = await readBoundedJsonOrThrow(req); } catch { return fail("Invalid JSON.", ["invalid_json"], 400); }
  const parsed = CreateSchema.safeParse(raw ?? {});
  if (!parsed.success) return fail("Invalid request.", ["invalid_request"], 400);

  let identity;
  try {
    identity = await ensureCanonicalAgentIdentity();
  } catch {
    return fail("Canonical Agent is unavailable.", ["agent_unavailable"], 503);
  }

  const conversation = await db.aiChatConversation.create({
    data: {
      userId: guard.session.userId,
      title: parsed.data.title || "New conversation",
      provider: resolveChatProvider(parsed.data.provider),
      model: parsed.data.model?.trim() || "",
      agentIdentityId: identity.id,
      capability: parsed.data.capability ?? "general",
    },
    select: {
      id: true, title: true, provider: true, model: true, archived: true,
      agentIdentityId: true, capability: true, createdAt: true, updatedAt: true,
    },
  });
  return ok({ conversation }, "Conversation created.", 201);
}
