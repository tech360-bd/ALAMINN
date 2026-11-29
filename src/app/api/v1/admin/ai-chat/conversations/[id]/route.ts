/** Get, rename/archive or delete a user-owned AI chat conversation. */
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Permission } from "@/lib/rbac";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

const PatchSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    archived: z.boolean().optional(),
    capability: z.enum(["general", "maya", "jara"]).optional(),
  })
  .refine((v) => v.title !== undefined || v.archived !== undefined || v.capability !== undefined, {
    message: "Provide title, archived, and/or capability.",
  });

function notFound() {
  return NextResponse.json(
    { success: false, message: "Conversation not found.", data: null, meta: {}, errors: ["not_found"] },
    { status: 404 }
  );
}

async function ownedConversation(req: NextRequest, id: string, permission: Permission) {
  const guard = await requirePermission(req, permission);
  if (guard.denied) return { denied: guard.response } as const;
  const conversation = await db.aiChatConversation.findFirst({
    where: { id, userId: guard.session.userId },
  });
  if (!conversation) return { denied: notFound() } as const;
  return { denied: null, conversation, userId: guard.session.userId } as const;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const access = await ownedConversation(req, id, "ai_tasks.view");
  if (access.denied) return access.denied;
  const messages = await db.aiChatMessage.findMany({
    where: { conversationId: id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 500,
    select: { id: true, role: true, content: true, provider: true, model: true, error: true, executionId: true, toolSources: true, createdAt: true },
  });
  const workflowTasks = await db.aiTask.findMany({
    where: { conversationId: id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 30,
    select: { id: true, workflow: true, objective: true, capability: true, status: true, approvalRequired: true, result: true, createdAt: true, completedAt: true },
  });
  return NextResponse.json({
    success: true,
    message: "Conversation loaded.",
    data: { conversation: access.conversation, messages, workflowTasks },
    meta: {},
    errors: [],
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const access = await ownedConversation(req, id, "ai_tasks.update");
  if (access.denied) return access.denied;
  let raw: unknown;
  try { raw = await readBoundedJsonOrThrow(req); } catch {
    return NextResponse.json({ success: false, message: "Invalid JSON.", data: null, meta: {}, errors: ["invalid_json"] }, { status: 400 });
  }
  const parsed = PatchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ success: false, message: parsed.error.message, data: null, meta: {}, errors: ["invalid_request"] }, { status: 400 });
  }
  const updated = await db.aiChatConversation.updateMany({
    where: { id, userId: access.userId },
    data: {
      ...(parsed.data.title ? { title: parsed.data.title } : {}),
      ...(parsed.data.archived !== undefined ? { archived: parsed.data.archived } : {}),
      ...(parsed.data.capability !== undefined ? { capability: parsed.data.capability } : {}),
    },
  });
  if (updated.count !== 1) return notFound();
  const conversation = await db.aiChatConversation.findFirst({
    where: { id, userId: access.userId },
    select: { id: true, title: true, archived: true, agentIdentityId: true, capability: true, updatedAt: true },
  });
  return NextResponse.json({ success: true, message: "Conversation updated.", data: { conversation }, meta: {}, errors: [] });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const access = await ownedConversation(req, id, "ai_tasks.delete");
  if (access.denied) return access.denied;
  const deleted = await db.aiChatConversation.deleteMany({
    where: { id, userId: access.userId, workflowTasks: { none: {} } },
  });
  if (deleted.count !== 1) {
    const stillOwned = await db.aiChatConversation.findFirst({ where: { id, userId: access.userId }, select: { id: true } });
    if (!stillOwned) return notFound();
    return NextResponse.json({
      success: false,
      message: "This conversation has persisted workflow drafts; retain it so each draft stays linked to its review history.",
      data: null,
      meta: {},
      errors: ["conversation_has_workflows"],
    }, { status: 409 });
  }
  return NextResponse.json({ success: true, message: "Conversation deleted.", data: { id }, meta: {}, errors: [] });
}
