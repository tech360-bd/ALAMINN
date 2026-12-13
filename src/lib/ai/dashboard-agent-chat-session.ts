import { db } from "@/lib/db";

export const DASHBOARD_AGENT_MAX_MESSAGES = 60;
export const DASHBOARD_AGENT_MAX_CONTEXT = 8;
export const DASHBOARD_AGENT_MAX_CONTENT_CHARS = 8000;

export type DashboardAgentHistoryItem = { role: "user" | "assistant"; content: string };

function sanitize(content: string): string {
  return content.trim().slice(0, DASHBOARD_AGENT_MAX_CONTENT_CHARS);
}

export async function resolveDashboardAgentConversation(params: {
  userId: string;
  agentId: string;
  requestedConversationId?: string | null;
}): Promise<{ conversationId: string }> {
  const requested = params.requestedConversationId?.trim();
  if (requested) {
    const existing = await db.aiChatConversation.findFirst({
      where: {
        id: requested,
        userId: params.userId,
        archived: false,
      },
      select: { id: true, title: true },
    });
    if (!existing) {
      throw Object.assign(new Error("Conversation not found."), { code: "conversation_not_found" });
    }
    // Ensure conversation belongs to the same dashboard agent context.
    const expectedTitle = dashboardConversationTitle(params.agentId);
    if (existing.title !== expectedTitle) {
      throw Object.assign(new Error("Conversation not found."), { code: "conversation_not_found" });
    }
    return { conversationId: existing.id };
  }

  // Reuse latest active conversation for this user+agent to preserve continuity.
  const title = dashboardConversationTitle(params.agentId);
  const existing = await db.aiChatConversation.findFirst({
    where: { userId: params.userId, title, archived: false },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  if (existing) return { conversationId: existing.id };

  const created = await db.aiChatConversation.create({
    data: {
      userId: params.userId,
      title,
      provider: "auto",
      model: "",
      archived: false,
      capability: "general",
    },
    select: { id: true },
  });
  return { conversationId: created.id };
}

export function dashboardConversationTitle(agentId: string): string {
  const safe = agentId.replace(/[^a-z0-9:_-]+/gi, "-").slice(0, 60) || "dashboard";
  return `Dashboard Agent: ${safe}`;
}

export async function loadDashboardAgentHistory(conversationId: string): Promise<DashboardAgentHistoryItem[]> {
  const rows = await db.aiChatMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: DASHBOARD_AGENT_MAX_CONTEXT,
    select: { role: true, content: true },
  });
  const out: DashboardAgentHistoryItem[] = [];
  for (const row of rows.reverse()) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    out.push({ role: row.role, content: sanitize(row.content) });
  }
  return out;
}

export async function countDashboardAgentMessages(conversationId: string): Promise<number> {
  return db.aiChatMessage.count({ where: { conversationId } });
}

export async function appendDashboardAgentMessage(params: {
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  model?: string | null;
  error?: string | null;
}): Promise<void> {
  if (params.role !== "user" && params.role !== "assistant") {
    throw new Error("Invalid role");
  }
  const content = sanitize(params.content);
  if (!content) return;
  await db.$transaction([
    db.aiChatMessage.create({
      data: {
        conversationId: params.conversationId,
        role: params.role,
        content,
        provider: params.provider ?? null,
        model: params.model ?? null,
        error: params.error ?? null,
      },
      select: { id: true },
    }),
    db.aiChatConversation.update({
      where: { id: params.conversationId },
      data: { updatedAt: new Date() },
      select: { id: true },
    }),
  ]);
}
