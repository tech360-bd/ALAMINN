import { createHash, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import {
  buildConversationContext,
  type ConversationContext,
  type ConversationHistoryMessage,
} from "@/lib/ai/conversation-context";
import { redactSensitiveText } from "@/lib/security/conversation-redaction";

export const AI_CONVERSATION_CONTEXT_MESSAGES = 12;
export const AI_CONVERSATION_MESSAGE_CHARS = 8_000;

export class ConversationPersistenceError extends Error {
  readonly code: "conversation_not_found" | "conversation_persistence_failed";

  constructor(message: string, code: "conversation_not_found" | "conversation_persistence_failed" = "conversation_persistence_failed") {
    super(message);
    this.name = "ConversationPersistenceError";
    this.code = code;
  }
}

function ownedWhere(conversationId: string, userId: string, includeArchived = false): { id: string; userId: string; archived?: false } {
  if (!userId.trim()) throw new ConversationPersistenceError("Conversation owner is required.");
  return { id: conversationId, userId, ...(includeArchived ? {} : { archived: false as const }) };
}

/** Load only server-owned roles, newest rows at the database boundary. */
export async function loadAiConversationContext(
  conversationId: string,
  options: { userId: string; maxMessages?: number; includeErrors?: boolean },
): Promise<ConversationContext> {
  const conversation = await db.aiChatConversation.findFirst({
    where: ownedWhere(conversationId, options.userId),
    select: { id: true },
  });
  if (!conversation) throw new ConversationPersistenceError("Conversation not found.", "conversation_not_found");
  const rows = await db.aiChatMessage.findMany({
    where: {
      conversationId,
      ...(options.includeErrors ? {} : { error: null }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    // Read a bounded larger window than the model context so older omitted
    // turns can be represented by the local summary instead of disappearing.
    take: Math.max(40, Math.min(options.maxMessages ?? AI_CONVERSATION_CONTEXT_MESSAGES, 100)),
    select: { role: true, content: true },
  });
  return buildConversationContext(rows.reverse(), {
    maxMessages: options.maxMessages ?? AI_CONVERSATION_CONTEXT_MESSAGES,
    maxMessageChars: AI_CONVERSATION_MESSAGE_CHARS,
  });
}

/** Persist a message and touch its owner-scoped conversation atomically. */
export async function appendAiConversationMessage(input: {
  conversationId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  model?: string | null;
  error?: string | null;
  executionId?: string | null;
}): Promise<{ id: string; createdAt: Date }> {
  if (input.role !== "user" && input.role !== "assistant") {
    throw new ConversationPersistenceError("Invalid conversation role.");
  }
  const content = redactSensitiveText(input.content).trim().slice(0, AI_CONVERSATION_MESSAGE_CHARS);
  if (!content && !input.error) throw new ConversationPersistenceError("Message content is required.");
  try {
    return await db.$transaction(async (tx) => {
      const touched = await tx.aiChatConversation.updateMany({
        where: ownedWhere(input.conversationId, input.userId),
        data: { updatedAt: new Date() },
      });
      if (touched.count !== 1) {
        throw new ConversationPersistenceError("Conversation not found or not owned.", "conversation_not_found");
        }
      return tx.aiChatMessage.create({
        data: {
          conversationId: input.conversationId,
          role: input.role,
          content,
          provider: input.provider ?? null,
          model: input.model ?? null,
          error: input.error ?? null,
          executionId: input.executionId ?? null,
        },
        select: { id: true, createdAt: true },
      });
    });
  } catch (error) {
    if (error instanceof ConversationPersistenceError) throw error;
    throw new ConversationPersistenceError("Unable to persist conversation message.");
  }
}

/** Delete server history and its conversation only when the caller owns it. */
export async function deleteAiConversation(input: { conversationId: string; userId: string }): Promise<boolean> {
  try {
    return await db.$transaction(async (tx) => {
      const conversation = await tx.aiChatConversation.findFirst({
        where: ownedWhere(input.conversationId, input.userId, true),
        select: { id: true },
      });
      if (!conversation) return false;
      await tx.aiChatMessage.deleteMany({ where: { conversationId: input.conversationId } });
      await tx.aiChatConversation.delete({ where: { id: input.conversationId } });
      return true;
    });
  } catch {
    return false;
  }
}

/** Resolve an owner-scoped conversation without trusting a browser-supplied title or role. */
export async function resolveAiConversation(input: {
  userId: string;
  conversationId?: string | null;
  title: string;
  capability: string;
}): Promise<{ conversationId: string }> {
  if (input.conversationId) {
    const existing = await db.aiChatConversation.findFirst({
      where: { id: input.conversationId, userId: input.userId, archived: false },
      select: { id: true },
    });
    if (!existing) throw new ConversationPersistenceError("Conversation not found.", "conversation_not_found");
    return { conversationId: existing.id };
  }
  const existing = await db.aiChatConversation.findFirst({
    where: { userId: input.userId, title: input.title, archived: false },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  if (existing) return { conversationId: existing.id };
  const created = await db.aiChatConversation.create({
    data: {
      userId: input.userId,
      title: input.title,
      capability: input.capability,
      provider: "auto",
      model: "",
      archived: false,
    },
    select: { id: true },
  });
  return { conversationId: created.id };
}

/** Stable digest for the existing per-user AgentExecution idempotency ledger. */
export function aiConversationRequestHash(input: {
  conversationId: string;
  message: string;
  capability: string;
  provider: string;
  model?: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify({
      conversationId: input.conversationId,
      message: input.message,
      capability: input.capability,
      provider: input.provider,
      model: input.model ?? "",
    }))
    .digest("hex");
}

export type AiConversationExecutionClaim =
  | { kind: "claimed"; executionId: string }
  | { kind: "duplicate"; executionId: string; requestHash: string }
  | { kind: "conflict"; executionId: string; requestHash: string };

/**
 * Claim one owner-scoped synchronous chat execution. The unique database key is
 * the final race barrier; a P2002 is re-read instead of invoking the provider.
 */
export async function claimAiConversationExecution(input: {
  userId: string;
  conversationId: string;
  agentIdentityId: string;
  capability: string;
  idempotencyKey: string;
  requestHash: string;
  requestedProvider: string;
  requestedModel?: string;
}): Promise<AiConversationExecutionClaim> {
  const key = { userId: input.userId, idempotencyKey: input.idempotencyKey };
  const existing = await db.agentExecution.findUnique({
    where: { userId_idempotencyKey: key },
    select: { id: true, requestHash: true },
  });
  if (existing) {
    return {
      kind: existing.requestHash === input.requestHash ? "duplicate" : "conflict",
      executionId: existing.id,
      requestHash: existing.requestHash,
    };
  }
  try {
    const created = await db.agentExecution.create({
      data: {
        id: randomUUID(),
        userId: input.userId,
        conversationId: input.conversationId,
        agentIdentityId: input.agentIdentityId,
        capability: input.capability,
        idempotencyKey: input.idempotencyKey,
        requestHash: input.requestHash,
        status: "accepted",
        requestedProvider: input.requestedProvider,
        requestedModel: input.requestedModel || null,
      },
      select: { id: true },
    });
    return { kind: "claimed", executionId: created.id };
  } catch (error) {
    if (!error || typeof error !== "object" || !("code" in error) || error.code !== "P2002") throw error;
    const raced = await db.agentExecution.findUnique({
      where: { userId_idempotencyKey: key },
      select: { id: true, requestHash: true },
    });
    if (!raced) throw error;
    return {
      kind: raced.requestHash === input.requestHash ? "duplicate" : "conflict",
      executionId: raced.id,
      requestHash: raced.requestHash,
    };
  }
}

export type { ConversationHistoryMessage };
