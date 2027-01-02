import { db } from "@/lib/db";
import {
  appendAiConversationMessage,
  loadAiConversationContext,
} from "@/lib/ai/conversation-persistence";
import type { ConversationHistoryMessage } from "@/lib/ai/conversation-context";

export const DASHBOARD_AGENT_MAX_MESSAGES = 60;
export const DASHBOARD_AGENT_MAX_CONTEXT = 8;
export const DASHBOARD_AGENT_MAX_CONTENT_CHARS = 8000;

export type DashboardAgentHistoryItem = ConversationHistoryMessage;

export function dashboardConversationTitle(agentId: string): string {
  const safe = agentId.replace(/[^a-z0-9:_-]+/gi, "-").slice(0, 60) || "dashboard";
  return `Dashboard Agent: ${safe}`;
}

export async function resolveDashboardAgentConversation(params: {
  userId: string;
  agentId: string;
  requestedConversationId?: string | null;
}): Promise<{ conversationId: string }> {
  const requested = params.requestedConversationId?.trim();
  const expectedTitle = dashboardConversationTitle(params.agentId);
  if (requested) {
    const existing = await db.aiChatConversation.findFirst({
      where: {
        id: requested,
        userId: params.userId,
        archived: false,
      },
      select: { id: true, title: true },
    });
    if (!existing || existing.title !== expectedTitle) {
      throw Object.assign(new Error("Conversation not found."), { code: "conversation_not_found" });
    }
    return { conversationId: existing.id };
  }

  // Reuse latest active conversation for this user+agent to preserve continuity.
  const existing = await db.aiChatConversation.findFirst({
    where: { userId: params.userId, title: expectedTitle, archived: false },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  if (existing) return { conversationId: existing.id };

  const created = await db.aiChatConversation.create({
    data: {
      userId: params.userId,
      title: expectedTitle,
      provider: "auto",
      model: "",
      archived: false,
      capability: "general",
    },
    select: { id: true },
  });
  return { conversationId: created.id };
}

export async function loadDashboardAgentHistory(
  conversationId: string,
  userId: string,
): Promise<DashboardAgentHistoryItem[]> {
  const context = await loadAiConversationContext(conversationId, {
    userId,
    maxMessages: DASHBOARD_AGENT_MAX_CONTEXT,
  });
  return context.messages;
}

export async function countDashboardAgentMessages(conversationId: string, userId: string): Promise<number> {
  const owned = await db.aiChatConversation.findFirst({
    where: { id: conversationId, userId },
    select: { id: true },
  });
  if (!owned) throw new Error("Conversation not found or not owned.");
  return db.aiChatMessage.count({ where: { conversationId, error: null } });
}

export async function appendDashboardAgentMessage(params: {
  conversationId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  model?: string | null;
  error?: string | null;
  executionId?: string | null;
}): Promise<void> {
  await appendAiConversationMessage(params);
}
