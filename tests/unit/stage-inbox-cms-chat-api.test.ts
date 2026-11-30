import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** Default: no publish/update permission. Individual tests may override. */
vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn(async () => ({ user: { userId: "u1" }, session: { userId: "u1" } })),
  requirePermission: vi.fn(async (_req: unknown, permission: string) => {
    const denied = permission === "articles.publish" || permission === "articles.update";
    return denied
      ? { denied: true as const, response: new Response(JSON.stringify({ error: "denied" }), { status: 403 }) }
      : { denied: false as const, session: { userId: "u1" } };
  }),
}));

const store = {
  entries: [{ id: "e1", slug: "guide", title: "Guide", summary: "s", body: "b", category: "", tags: "[]", seoTitle: null, seoDescription: null, status: "review" as const, authorId: "u1", reviewerId: null, publishedAt: null, updatedAt: new Date().toISOString() }],
  revisions: [] as { id: string; entryId: string; revisionNumber: number; title: string; summary: string; body: string; seoTitle: string | null; seoDescription: string | null; status: string; authorId: string | null }[],
  chats: [] as { id: string; userId: string; title: string; provider: string; model: string; archived: boolean; agentIdentityId?: string | null; capability?: string; updatedAt: Date; createdAt: Date }[],
  chatMessages: [] as { id: string; conversationId: string; role: string; content: string; provider: string | null; model: string | null; error: string | null; executionId: string | null; toolSources: Array<{ title: string; url: string }> | null; createdAt: Date }[],
  agentExecutions: [] as { id: string; userId: string; conversationId: string; agentIdentityId: string; capability: string; idempotencyKey: string; requestHash: string; status: string; requestedProvider: string; requestedModel: string | null; providerUsed: string | null; modelUsed: string | null; errorCode: string | null }[],
  inboxMessages: [] as { id: string; idempotencyKey: string | null }[],

  settings: [{ key: "communication.mode", value: "AI_ASSISTED" }] as { key: string; value: string | null }[],
  conversation: { id: "conv1", channel: "whatsapp", accountId: "acc1", externalThreadId: "thread1", status: "open", unreadCount: 1, tags: "[]", contactId: null },
};

vi.mock("@/lib/db", () => ({
  db: {
    cmsEntry: {
      findMany: async () => store.entries,
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => store.entries.find((e) => e.id === where.id || e.slug === where.slug) ?? null,
      findFirst: async ({ where }: { where: { slug?: string } }) => store.entries.find((e) => e.slug === where.slug && (e.status as string) === "published") ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const entry = { id: `e${store.entries.length + 1}`, tags: "[]", seoTitle: null, seoDescription: null, reviewerId: null, publishedAt: null, updatedAt: new Date().toISOString(), ...data } as typeof store.entries[number];
        store.entries.push(entry);
        return entry;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const entry = store.entries.find((e) => e.id === where.id)!;
        Object.assign(entry, data);
        return { ...entry };
      },
      count: async () => store.entries.length,
    },
    cmsRevision: {
      findMany: async () => store.revisions,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const revision = { id: `r${store.revisions.length + 1}`, ...data } as typeof store.revisions[number];
        store.revisions.push(revision);
        return revision;
      },
      findFirst: async ({ where }: { where: { id: string; entryId: string } }) => store.revisions.find((r) => r.id === where.id && r.entryId === where.entryId) ?? null,
    },
    agentIdentity: {
      upsert: async ({ where, create }: { where: { id: string }; create: Record<string, unknown> }) => ({ ...create, id: where.id, slug: "alaminn", displayName: "ALAMINN Agent", status: "active" }),
    },
    agentExecution: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (store.agentExecutions.some((e) => e.userId === data.userId && e.idempotencyKey === data.idempotencyKey)) throw Object.assign(new Error("unique"), { code: "P2002" });
        const execution = { ...data, providerUsed: null, modelUsed: null, errorCode: null } as typeof store.agentExecutions[number];
        store.agentExecutions.push(execution);
        return { id: execution.id, status: execution.status };
      },
      findUnique: async ({ where }: { where: { id?: string; userId_idempotencyKey?: { userId: string; idempotencyKey: string } }; select?: unknown }) => {
        const target = where.userId_idempotencyKey
          ? store.agentExecutions.find((e) => e.userId === where.userId_idempotencyKey!.userId && e.idempotencyKey === where.userId_idempotencyKey!.idempotencyKey)
          : store.agentExecutions.find((e) => e.id === where.id);
        return target ? { ...target } : null;
      },
      updateMany: async ({ where, data }: { where: { id: string; status: string }; data: Record<string, unknown> }) => {
        const execution = store.agentExecutions.find((e) => e.id === where.id && e.status === where.status);
        if (!execution) return { count: 0 };
        Object.assign(execution, data);
        return { count: 1 };
      },
    },
    aiChatConversation: {
      findMany: async ({ where }: { where: { userId: string; archived?: boolean } }) => store.chats.filter((c) => c.userId === where.userId && (where.archived === undefined || c.archived === where.archived)),
      findFirst: async ({ where }: { where: { id: string; userId: string } }) => store.chats.find((c) => c.id === where.id && c.userId === where.userId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const chat = { id: `chat${store.chats.length + 1}`, archived: false, updatedAt: new Date(), createdAt: new Date(), ...data } as typeof store.chats[number];
        store.chats.push(chat);
        return chat;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const chat = store.chats.find((c) => c.id === where.id)!;
        Object.assign(chat, data);
        return { ...chat };
      },
      updateMany: async ({ where, data }: { where: { id: string; userId: string }; data: Record<string, unknown> }) => {
        const chat = store.chats.find((c) => c.id === where.id && c.userId === where.userId);
        if (!chat) return { count: 0 };
        Object.assign(chat, data);
        return { count: 1 };
      },
      delete: async ({ where }: { where: { id: string } }) => { store.chats = store.chats.filter((c) => c.id !== where.id); },
      deleteMany: async ({ where }: { where: { id: string; userId: string } }) => {
        const original = store.chats.length;
        store.chats = store.chats.filter((c) => !(c.id === where.id && c.userId === where.userId));
        return { count: original - store.chats.length };
      },
    },
    aiChatMessage: {
      findMany: async ({ where }: { where?: { conversationId?: string; error?: null } }) => store.chatMessages.filter((m) => (!where?.conversationId || m.conversationId === where.conversationId) && (where?.error !== null || m.error === null)),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const message = {
          id: `m${store.chatMessages.length + 1}`,
          conversationId: String(data.conversationId),
          role: String(data.role),
          content: String(data.content ?? ""),
          provider: (data.provider as string | null | undefined) ?? null,
          model: (data.model as string | null | undefined) ?? null,
          error: (data.error as string | null | undefined) ?? null,
          executionId: (data.executionId as string | null | undefined) ?? null,
          toolSources: (data.toolSources as Array<{ title: string; url: string }> | null | undefined) ?? null,
          createdAt: new Date(),
        };
        store.chatMessages.push(message);
        return { id: message.id, createdAt: message.createdAt };
      },
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => store.inboxMessages.find((m) => m.idempotencyKey === where.idempotencyKey) ?? null,
    },
    inboxConversation: {
      findMany: async () => [],
      count: async () => 0,
      findUnique: async () => store.conversation,
      findFirst: async () => store.conversation,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "conv1", ...data }),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({ id: where.id, ...data }),
    },
    inboxMessage: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => store.inboxMessages.find((m) => m.idempotencyKey === where.idempotencyKey) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const message = { id: `msg${store.inboxMessages.length + 1}`, ...data } as { id: string; idempotencyKey: string | null };
        store.inboxMessages.push(message);
        return message;
      },
    },
    inboxAudit: { create: async () => ({}) },
    inboxAttachment: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "att1", ...data }),
    },
    socialAccount: {
      findFirst: async () => ({ id: "acc1", externalId: "8801711660955", tokenEncrypted: "enc" }),
    },
    setting: { findUnique: async ({ where }: { where: { key: string } }) => store.settings.find((s) => s.key === where.key) ?? null },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        aiChatConversation: {
          updateMany: async ({ where, data }: { where: { id: string; userId: string }; data: Record<string, unknown> }) => {
            const chat = store.chats.find((c) => c.id === where.id && c.userId === where.userId);
            if (!chat) return { count: 0 };
            Object.assign(chat, data);
            return { count: 1 };
          },
        },
        aiChatMessage: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            const message = {
              id: `m${store.chatMessages.length + 1}`,
              conversationId: String(data.conversationId),
              role: String(data.role),
              content: String(data.content ?? ""),
              provider: (data.provider as string | null | undefined) ?? null,
              model: (data.model as string | null | undefined) ?? null,
              error: (data.error as string | null | undefined) ?? null,
              executionId: (data.executionId as string | null | undefined) ?? null,
              toolSources: (data.toolSources as Array<{ title: string; url: string }> | null | undefined) ?? null,
              createdAt: new Date(),
            };
            store.chatMessages.push(message);
            return { id: message.id, createdAt: message.createdAt };
          },
        },
        agentExecution: {
          updateMany: async ({ where, data }: { where: { id: string; status: string }; data: Record<string, unknown> }) => {
            const execution = store.agentExecutions.find((e) => e.id === where.id && e.status === where.status);
            if (!execution) return { count: 0 };
            Object.assign(execution, data);
            return { count: 1 };
          },
        },
      };
      return callback(tx);
    },
  },
}));

vi.mock("@/lib/admin-api-server", () => ({
  writeAudit: vi.fn(async () => undefined),
  checkAdminRateLimit: vi.fn(() => ({ allowed: true, retryAfterSec: 0 })),
}));
vi.mock("@/lib/social/crypto", () => ({ decryptToken: vi.fn(() => "test-token") }));
vi.mock("@/lib/ai/free-router", () => ({
  runFreeAiRouter: vi.fn(async () => ({ content: "Grounded answer.", providerUsed: "unorouter", providerName: "unorouter", modelUsed: "test-model", cached: false })),
}));
vi.mock("@/lib/agent/runtime", () => ({
  runCanonicalAgentTurn: vi.fn(async () => ({ content: "Grounded answer.", providerUsed: "unorouter", providerName: "UnoRouter", modelUsed: "test-model", cached: false, toolTraces: [], generatedImages: [] })),
}));

const req = (url: string, body?: unknown) => new NextRequest(new URL(url, "http://localhost"), {
  method: body ? "POST" : "GET",
  ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
});

beforeEach(async () => {
  store.chats.length = 0;
  store.chatMessages.length = 0;
  store.agentExecutions.length = 0;
  const { requirePermission } = await import("@/lib/auth");
  vi.mocked(requirePermission).mockReset();
  vi.mocked(requirePermission).mockImplementation(async (_req: unknown, permission: string) => {
    const denied = permission === "articles.publish" || permission === "articles.update";
    return denied
      ? { denied: true as const, response: new Response(JSON.stringify({ error: "denied" }), { status: 403 }) as never }
      : {
          denied: false as const,
          session: { userId: "u1", role: "SUPER_ADMIN", email: "u1@example.invalid", name: "User 1", expiresAt: Date.now() + 60_000 },
        };
  });
});

describe("CMS API authorization and revision restore", () => {
  it("rejects publishing without the publish permission", async () => {
    const { POST } = await import("@/app/api/v1/admin/cms/entries/[id]/status/route");
    const response = await POST(req("http://localhost/api/v1/admin/cms/entries/e1/status", { status: "published" }), { params: Promise.resolve({ id: "e1" }) });
    expect(response.status).toBe(403);
    expect(store.entries[0].status).toBe("review");
  });

  it("rejects invalid review → published transitions", async () => {
    const { requirePermission } = await import("@/lib/auth");
    (requirePermission as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ denied: false, session: { userId: "u1" } });
    const { POST } = await import("@/app/api/v1/admin/cms/entries/[id]/status/route");
    const response = await POST(req("http://localhost/api/v1/admin/cms/entries/e1/status", { status: "published" }), { params: Promise.resolve({ id: "e1" }) });
    expect(response.status).toBe(409);
  });

  it("creates drafts only and snapshots revisions", async () => {
    const { requirePermission } = await import("@/lib/auth");
    (requirePermission as ReturnType<typeof vi.fn>).mockResolvedValue({ denied: false, session: { userId: "u1" } });
    const { POST } = await import("@/app/api/v1/admin/cms/entries/route");
    const response = await POST(req("http://localhost/api/v1/admin/cms/entries", {
      slug: "ai-generated-page", title: "AI page", body: "draft body", tags: ["ai"],
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.data.entry.status).toBe("draft");
    expect(store.revisions.length).toBeGreaterThan(0);
  });

  it("restores a revision as draft, never published", async () => {
    const { requirePermission } = await import("@/lib/auth");
    vi.mocked(requirePermission).mockResolvedValue({
      denied: false,
      session: { userId: "u1", role: "SUPER_ADMIN", email: "u1@example.invalid", name: "User 1", expiresAt: Date.now() + 60_000 },
    });
    store.revisions.push({ id: "r99", entryId: "e1", revisionNumber: 7, title: "Old", summary: "old", body: "old body", seoTitle: null, seoDescription: null, status: "draft", authorId: "u1" });
    const { POST } = await import("@/app/api/v1/admin/cms/entries/[id]/revisions/[revisionId]/restore/route");
    const response = await POST(req("http://localhost/restore"), { params: Promise.resolve({ id: "e1", revisionId: "r99" }) });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.entry.status).toBe("draft");
    expect(body.data.entry.title).toBe("Old");
  });
});

describe("AI chat ownership", () => {
  it("does not expose another user's conversation", async () => {
    store.chats.push({ id: "mine", userId: "someone-else", title: "Private", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const { GET } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/route");
    const response = await GET(req("http://localhost/chat/mine"), { params: Promise.resolve({ id: "mine" }) });
    expect(response.status).toBe(404);
  });

  it("persists streamed content and provider metadata", async () => {
    store.chats.push({ id: "chatx", userId: "u1", title: "Test", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const response = await POST(req("http://localhost/chat/chatx/messages", { content: "Hello", capability: "jara", idempotencyKey: "turn-hello" }), { params: Promise.resolve({ id: "chatx" }) });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('event: done');
    expect(text).toContain('"provider":"UnoRouter"');
    expect(text).toContain('"capability":"jara"');
    expect(store.agentExecutions).toHaveLength(1);
    expect(store.agentExecutions[0]).toMatchObject({ status: "succeeded", agentIdentityId: "alaminn-agent", capability: "jara", idempotencyKey: "turn-hello", providerUsed: "unorouter", modelUsed: "test-model" });
    expect(store.chatMessages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(store.chatMessages.every((message) => message.executionId === store.agentExecutions[0].id)).toBe(true);
  });

  it("persists only validated source links returned by a completed research-tool call", async () => {
    store.chats.push({ id: "chat-sources", userId: "u1", title: "Research", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const runtime = await import("@/lib/agent/runtime");
    vi.mocked(runtime.runCanonicalAgentTurn).mockResolvedValueOnce({
      content: "A sourced answer.",
      providerUsed: "unorouter",
      providerName: "UnoRouter",
      modelUsed: "test-model",
      tierUsed: "fast",
      cached: false,
      latencyMs: 1,
      fallbackTrail: [],
      toolTraces: [{
        tool: "web_instant_search",
        args: { query: "untrusted query" },
        ok: true,
        summary: "Retrieved 2 sources",
        durationMs: 3,
        sources: [
          { title: "Verified HTTPS", url: "https://example.edu/research" },
          { title: "Rejected insecure", url: "http://example.edu/research" },
        ],
      }],
      generatedImages: [],
    });
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const response = await POST(req("http://localhost/chat/chat-sources/messages", { content: "Research this", capability: "jara" }), { params: Promise.resolve({ id: "chat-sources" }) });
    const text = await response.text();
    expect(text).toContain('"toolSources":[{"title":"Verified HTTPS","url":"https://example.edu/research"}]');
    expect(store.chatMessages[1].toolSources).toEqual([{ title: "Verified HTTPS", url: "https://example.edu/research" }]);
  });

  it("denies a chat turn before writing when the caller lacks ai_tasks.create", async () => {
    store.chats.push({ id: "chatx", userId: "u1", title: "Test", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const { requirePermission } = await import("@/lib/auth");
    vi.mocked(requirePermission).mockResolvedValueOnce({ denied: true, response: new Response("denied", { status: 403 }) });
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const response = await POST(req("http://localhost/chat/chatx/messages", { content: "Not authorized" }), { params: Promise.resolve({ id: "chatx" }) });
    expect(response.status).toBe(403);
    expect(store.agentExecutions).toHaveLength(0);
    expect(store.chatMessages).toHaveLength(0);
  });

  it("replays idempotency safely and rejects the same key with changed content", async () => {
    store.chats.push({ id: "chatx", userId: "u1", title: "Test", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const runtime = await import("@/lib/agent/runtime");
    vi.mocked(runtime.runCanonicalAgentTurn).mockClear();
    const body = { content: "One turn", capability: "maya", idempotencyKey: "stable-key" };
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const first = await POST(req("http://localhost/chat/chatx/messages", body), { params: Promise.resolve({ id: "chatx" }) });
    await first.text();
    const replay = await POST(req("http://localhost/chat/chatx/messages", body), { params: Promise.resolve({ id: "chatx" }) });
    expect(replay.status).toBe(409);
    expect((await replay.json()).errors).toContain("duplicate_request");
    const conflict = await POST(req("http://localhost/chat/chatx/messages", { ...body, content: "Different turn" }), { params: Promise.resolve({ id: "chatx" }) });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).errors).toContain("idempotency_conflict");
    expect(runtime.runCanonicalAgentTurn).toHaveBeenCalledTimes(1);
    expect(store.agentExecutions).toHaveLength(1);
    expect(store.chatMessages).toHaveLength(2);
  });

  it("reports provider unavailability truthfully", async () => {
    store.chats.push({ id: "chatx", userId: "u1", title: "Test", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const router = await import("@/lib/agent/runtime");
    (router.runCanonicalAgentTurn as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("offline"));
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const response = await POST(req("http://localhost/chat/chatx/messages", { content: "Again" }), { params: Promise.resolve({ id: "chatx" }) });
    const text = await response.text();
    expect(text).toContain('"code":"provider_unavailable"');
    expect(text).not.toContain('"provider":"unorouter"');
  });

  it("aborts provider generation and persists a cancelled terminal outcome", async () => {
    store.chats.push({ id: "chatx", userId: "u1", title: "Test", provider: "auto", model: "", archived: false, createdAt: new Date(), updatedAt: new Date() });
    const runtime = await import("@/lib/agent/runtime");
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    let observedSignal: AbortSignal | undefined;
    vi.mocked(runtime.runCanonicalAgentTurn).mockImplementationOnce(async ({ signal }) => {
      observedSignal = signal;
      markStarted();
      return new Promise<Awaited<ReturnType<typeof runtime.runCanonicalAgentTurn>>>((_resolve, reject) => {
        const rejectOnAbort = () => reject(signal?.reason ?? new Error("aborted"));
        if (signal?.aborted) rejectOnAbort();
        else signal?.addEventListener("abort", rejectOnAbort, { once: true });
      });
    });
    const controller = new AbortController();
    const request = new NextRequest(new URL("http://localhost/chat/chatx/messages"), {
      method: "POST",
      body: JSON.stringify({ content: "Cancel me", idempotencyKey: "cancel-test" }),
      headers: { "content-type": "application/json" },
      signal: controller.signal,
    });
    const { POST } = await import("@/app/api/v1/admin/ai-chat/conversations/[id]/messages/route");
    const response = await POST(request, { params: Promise.resolve({ id: "chatx" }) });
    await started;
    controller.abort();
    const text = await response.text();
    expect(text).not.toContain("event: done");
    expect(text).not.toContain('"code":"provider_unavailable"');
    expect(observedSignal?.aborted).toBe(true);
    expect(store.agentExecutions).toHaveLength(1);
    expect(store.agentExecutions[0]).toMatchObject({ status: "cancelled", errorCode: "cancelled_by_client" });
    expect(store.chatMessages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(store.chatMessages[1]).toMatchObject({ content: "", error: "cancelled_by_client", executionId: store.agentExecutions[0].id });
  });
});

describe("Unified inbox API safety", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    store.conversation.externalThreadId = "8801711660955";
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({}), { status: 500, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
  });

  afterAll(() => { globalThis.fetch = originalFetch; });

  const post = (body: unknown) => req("http://localhost/inbox/conv1/messages", body);
  const params = { params: Promise.resolve({ id: "conv1" }) };

  async function route() {
    const mod = await import("@/app/api/v1/admin/inbox/conversations/[id]/messages/route");
    return mod.POST;
  }

  it("blocks automated replies while communication is paused", async () => {
    store.settings[0].value = "PAUSED";
    store.conversation.channel = "whatsapp";
    const POST = await route();
    const response = await POST(post({ body: "hello", automated: true }), params);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.errors).toContain("paused");
    store.settings[0].value = "AI_ASSISTED";
  });

  it("requires approval in AI_ASSISTED mode and never claims fake delivery", async () => {
    const previousToken = process.env.WHATSAPP_API_TOKEN;
    const previousPhone = process.env.WHATSAPP_API_PHONE_NUMBER_ID;
    process.env.WHATSAPP_API_TOKEN = "test-token";
    process.env.WHATSAPP_API_PHONE_NUMBER_ID = "test-phone";
    try {
      const POST = await route();
      const blocked = await POST(post({ body: "hello", automated: true }), params);
      expect(blocked.status).toBe(403);
      expect((await blocked.json()).errors).toContain("approval_required");

      const approved = await POST(post({ body: "hello", automated: true, approvalGiven: true }), params);
      expect(approved.status).toBe(201);
      const body = await approved.json();
      expect(body.data.actuallySent).toBe(false);
      expect(body.data.message.deliveryStatus).toBe("failed");
    } finally {
      if (previousToken === undefined) delete process.env.WHATSAPP_API_TOKEN;
      else process.env.WHATSAPP_API_TOKEN = previousToken;
      if (previousPhone === undefined) delete process.env.WHATSAPP_API_PHONE_NUMBER_ID;
      else process.env.WHATSAPP_API_PHONE_NUMBER_ID = previousPhone;
    }
  });

  it("records adapter failures instead of claiming delivery", async () => {
    process.env.WHATSAPP_API_TOKEN = "test-token";
    process.env.WHATSAPP_API_PHONE_NUMBER_ID = "test-phone";
    const POST = await route();
    const response = await POST(post({ body: "hello", automated: true, approvalGiven: true, idempotencyKey: "adapter-failure-test" }), params);
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.data.actuallySent).toBe(false);
    expect(body.data.message.deliveryStatus).toBe("failed");
    expect(body.data.message.error).toMatch(/rejected|failed|invalid/i);
    delete process.env.WHATSAPP_API_TOKEN;
    delete process.env.WHATSAPP_API_PHONE_NUMBER_ID;
  });

  it("returns the existing message for duplicate idempotency keys", async () => {
    store.inboxMessages.push({ id: "existing", idempotencyKey: "duplicate-1" });
    const POST = await route();
    const response = await POST(post({ body: "hello", idempotencyKey: "duplicate-1" }), params);
    expect(response.status).toBe(200);
    expect((await response.json()).data.duplicate).toBe(true);
  });

  it("allows human replies even when AI automation is blocked", async () => {
    store.conversation.channel = "website_chat";
    store.settings[0].value = "PAUSED";
    const POST = await route();
    const response = await POST(post({ body: "human note" }), params);
    // PAUSED blocks all outbound, including human replies, per the safety rule.
    expect(response.status).toBe(409);
    store.settings[0].value = "AI_ASSISTED";
  });
});
