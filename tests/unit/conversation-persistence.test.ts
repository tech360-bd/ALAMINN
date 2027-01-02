import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  findMessages: vi.fn(),
  updateMany: vi.fn(),
  createMessage: vi.fn(),
  findForDelete: vi.fn(),
  deleteMessages: vi.fn(),
  deleteConversation: vi.fn(),
  transaction: vi.fn(),
  findExecution: vi.fn(),
  createExecution: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    aiChatConversation: {
      findFirst: mocks.findConversation,
      updateMany: mocks.updateMany,
    },
    aiChatMessage: {
      findMany: mocks.findMessages,
      create: mocks.createMessage,
    },
    agentExecution: {
      findUnique: mocks.findExecution,
      create: mocks.createExecution,
    },
    $transaction: mocks.transaction,
  },
}));

import {
  appendAiConversationMessage,
  claimAiConversationExecution,
  deleteAiConversation,
  loadAiConversationContext,
} from "@/lib/ai/conversation-persistence";
import { redactSensitiveValue } from "@/lib/security/conversation-redaction";

function transactionTx() {
  return {
    aiChatConversation: {
      updateMany: mocks.updateMany,
      findFirst: mocks.findForDelete,
      delete: mocks.deleteConversation,
    },
    aiChatMessage: {
      create: mocks.createMessage,
      deleteMany: mocks.deleteMessages,
    },
  };
}

describe("conversation persistence security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback: (tx: ReturnType<typeof transactionTx>) => unknown) => callback(transactionTx()));
    mocks.findConversation.mockResolvedValue({ id: "conversation-1" });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.createMessage.mockResolvedValue({ id: "message-1", createdAt: new Date() });
    mocks.findForDelete.mockResolvedValue({ id: "conversation-1" });
    mocks.deleteMessages.mockResolvedValue({ count: 1 });
    mocks.deleteConversation.mockResolvedValue({ id: "conversation-1" });
    mocks.findExecution.mockResolvedValue(null);
    mocks.createExecution.mockResolvedValue({ id: "execution-1" });
  });

  it("requires an owner and excludes archived conversations when loading context", async () => {
    mocks.findConversation.mockResolvedValue(null);
    await expect(loadAiConversationContext("conversation-1", { userId: "owner-1" })).rejects.toMatchObject({
      code: "conversation_not_found",
    });
    expect(mocks.findConversation).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "conversation-1", userId: "owner-1", archived: false },
    }));
    expect(mocks.findMessages).not.toHaveBeenCalled();
  });

  it("does not append when the owner-scoped conversation update affects no row", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    await expect(appendAiConversationMessage({
      conversationId: "conversation-1",
      userId: "owner-1",
      role: "user",
      content: "hello",
    })).rejects.toMatchObject({ code: "conversation_not_found" });
    expect(mocks.createMessage).not.toHaveBeenCalled();
  });

  it("turns transaction failures into a persistence error instead of silent success", async () => {
    mocks.transaction.mockRejectedValue(new Error("database unavailable"));
    await expect(appendAiConversationMessage({
      conversationId: "conversation-1",
      userId: "owner-1",
      role: "assistant",
      content: "answer",
    })).rejects.toMatchObject({ code: "conversation_persistence_failed" });
  });

  it("returns false rather than reporting a successful delete on transaction failure", async () => {
    mocks.transaction.mockRejectedValue(new Error("database unavailable"));
    await expect(deleteAiConversation({ conversationId: "conversation-1", userId: "owner-1" })).resolves.toBe(false);
    expect(mocks.deleteConversation).not.toHaveBeenCalled();
  });

  it("keeps a bounded newest window and summarizes omitted older turns", async () => {
    mocks.findMessages.mockResolvedValue(
      Array.from({ length: 40 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        content: `message-${index}`,
      })),
    );
    const context = await loadAiConversationContext("conversation-1", { userId: "owner-1" });
    expect(mocks.findMessages).toHaveBeenCalledWith(expect.objectContaining({ take: 40 }));
    expect(context.messages).toHaveLength(12);
    expect(context.summary).toContain("message-");
    expect(context.messages.every((message) => message.role === "user" || message.role === "assistant")).toBe(true);
  });

  it("claims one owner-scoped execution with a durable idempotency key", async () => {
    await expect(claimAiConversationExecution({
      userId: "owner-1",
      conversationId: "conversation-1",
      agentIdentityId: "identity-1",
      capability: "general",
      idempotencyKey: "voice-key-1",
      requestHash: "hash-1",
      requestedProvider: "auto",
    })).resolves.toEqual({ kind: "claimed", executionId: "execution-1" });
    expect(mocks.createExecution).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: "owner-1",
        conversationId: "conversation-1",
        idempotencyKey: "voice-key-1",
        requestHash: "hash-1",
        status: "accepted",
      }),
    }));
  });

  it("distinguishes duplicate retries from key reuse with a different request", async () => {
    mocks.findExecution.mockResolvedValue({ id: "execution-1", requestHash: "hash-1" });
    const input = {
      userId: "owner-1",
      conversationId: "conversation-1",
      agentIdentityId: "identity-1",
      capability: "general",
      idempotencyKey: "voice-key-1",
      requestHash: "hash-1",
      requestedProvider: "auto",
    };
    await expect(claimAiConversationExecution(input)).resolves.toMatchObject({ kind: "duplicate" });
    await expect(claimAiConversationExecution({ ...input, requestHash: "hash-2" })).resolves.toMatchObject({ kind: "conflict" });
    expect(mocks.createExecution).not.toHaveBeenCalled();
  });

  it("re-reads a unique-key race without creating a second provider execution", async () => {
    mocks.findExecution
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "execution-race", requestHash: "hash-1" });
    mocks.createExecution.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(claimAiConversationExecution({
      userId: "owner-1",
      conversationId: "conversation-1",
      agentIdentityId: "identity-1",
      capability: "general",
      idempotencyKey: "voice-key-1",
      requestHash: "hash-1",
      requestedProvider: "auto",
    })).resolves.toEqual({ kind: "duplicate", executionId: "execution-race", requestHash: "hash-1" });
    expect(mocks.createExecution).toHaveBeenCalledOnce();
  });

  it("redacts nested values and fails closed beyond the recursion limit", () => {
    const value = { outer: { token: "sk-live-1234567890abcdef", nested: { value: "sk-live-1234567890abcdef" } } };
    let deep: unknown = { value: "sk-live-1234567890abcdef" };
    for (let index = 0; index < 12; index += 1) deep = { nested: deep };
    const serialized = JSON.stringify(redactSensitiveValue({ ...value, deep }));
    expect(serialized).not.toContain("sk-live-1234567890abcdef");
    expect(serialized).toContain("[redacted]");
  });
});
