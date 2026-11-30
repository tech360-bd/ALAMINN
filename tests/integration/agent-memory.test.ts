import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { retrieveAgentMemories } from "@/lib/agent/memory";
import { GET as listMemories, POST as createMemory } from "@/app/api/v1/admin/ai-chat/memories/route";
import { DELETE as removeMemory } from "@/app/api/v1/admin/ai-chat/memories/[id]/route";

describe("canonical Agent persistent memory API", () => {
  const userIds: string[] = [];
  const sessionIds: string[] = [];

  afterAll(async () => {
    await db.agentMemoryRecord.deleteMany({ where: { userId: { in: userIds } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.adminSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("enforces server-side permission and owner isolation for create, retrieval, and deletion", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ownerId = `memory-owner-${suffix}`;
    const otherOwnerId = `memory-other-${suffix}`;
    const viewerId = `memory-viewer-${suffix}`;
    userIds.push(ownerId, otherOwnerId, viewerId);

    for (const [id, role] of [[ownerId, "OWNER"], [otherOwnerId, "OWNER"], [viewerId, "VIEWER"]] as const) {
      await db.user.create({ data: { id, email: `${id}@example.invalid`, name: id, role } });
      const sessionId = `session-${id}`;
      sessionIds.push(sessionId);
      await db.adminSession.create({ data: { id: sessionId, userId: id, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    }

    const cookieFor = async (userId: string, role: string) => {
      const sessionId = `session-${userId}`;
      const token = await createToken(userId, role, { sessionId, email: `${userId}@example.invalid`, name: userId });
      return `${AUTH_COOKIE}=${token}`;
    };
    const request = (url: string, cookie: string, init: RequestInit = {}) => new NextRequest(url, {
      method: init.method,
      body: init.body,
      headers: { cookie, ...(init.headers as Record<string, string> | undefined) },
    });
    const ownerCookie = await cookieFor(ownerId, "OWNER");
    const otherCookie = await cookieFor(otherOwnerId, "OWNER");
    const viewerCookie = await cookieFor(viewerId, "VIEWER");

    expect((await listMemories(request("http://localhost/api/v1/admin/ai-chat/memories", ownerCookie))).status).toBe(200);
    const deniedCreate = await createMemory(request("http://localhost/api/v1/admin/ai-chat/memories", viewerCookie, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Denied", content: "This should not be saved." }),
    }));
    expect(deniedCreate.status).toBe(403);

    const savedResponse = await createMemory(request("http://localhost/api/v1/admin/ai-chat/memories", ownerCookie, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Writing preference", content: "Use concise, plain-language explanations and avoid unnecessary jargon." }),
    }));
    expect(savedResponse.status).toBe(201);
    const saved = (await savedResponse.json()).data.memory as { id: string; userId?: string; title: string; content: string };
    expect(saved).toMatchObject({ title: "Writing preference", content: "Use concise, plain-language explanations and avoid unnecessary jargon." });
    expect(saved.userId).toBeUndefined();

    const ownList = await listMemories(request("http://localhost/api/v1/admin/ai-chat/memories", ownerCookie));
    expect((await ownList.json()).data.memories).toHaveLength(1);
    const otherList = await listMemories(request("http://localhost/api/v1/admin/ai-chat/memories", otherCookie));
    expect((await otherList.json()).data.memories).toHaveLength(0);
    expect((await retrieveAgentMemories(ownerId, "How should my explanations sound?", 5)).map((memory) => memory.id)).toEqual([saved.id]);
    expect(await retrieveAgentMemories(otherOwnerId, "How should my explanations sound?", 5)).toEqual([]);
    expect(await retrieveAgentMemories(ownerId, "unrelated travel query", 5)).toEqual([]);

    const crossOwnerDelete = await removeMemory(request(`http://localhost/api/v1/admin/ai-chat/memories/${saved.id}`, otherCookie, { method: "DELETE" }), { params: Promise.resolve({ id: saved.id }) });
    expect(crossOwnerDelete.status).toBe(404);
    expect(await db.agentMemoryRecord.findUnique({ where: { id: saved.id } })).not.toBeNull();

    const deleted = await removeMemory(request(`http://localhost/api/v1/admin/ai-chat/memories/${saved.id}`, ownerCookie, { method: "DELETE" }), { params: Promise.resolve({ id: saved.id }) });
    expect(deleted.status).toBe(200);
    expect(await db.agentMemoryRecord.findUnique({ where: { id: saved.id } })).toBeNull();

    const oversize = await createMemory(request("http://localhost/api/v1/admin/ai-chat/memories", ownerCookie, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Too large", content: "x".repeat(2_001) }),
    }));
    expect(oversize.status).toBe(400);
  });
});
