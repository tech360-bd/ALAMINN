import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { retrieveAgentKnowledge } from "@/lib/agent/knowledge";
import { GET as listKnowledge, POST as createKnowledge } from "@/app/api/v1/admin/ai-chat/knowledge/route";
import { DELETE as deleteKnowledge, GET as getKnowledge, PATCH as updateKnowledge } from "@/app/api/v1/admin/ai-chat/knowledge/[id]/route";

describe("canonical Agent private knowledge API and retrieval", () => {
  const userIds: string[] = [];
  const documentIds: string[] = [];

  afterAll(async () => {
    await db.agentKnowledgeDocument.deleteMany({ where: { id: { in: documentIds } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.adminSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("creates, retrieves, updates, isolates, and deletes only the authenticated owner's documents", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ownerId = `knowledge-owner-${suffix}`;
    const otherOwnerId = `knowledge-other-${suffix}`;
    const viewerId = `knowledge-viewer-${suffix}`;
    userIds.push(ownerId, otherOwnerId, viewerId);

    for (const [id, role] of [[ownerId, "OWNER"], [otherOwnerId, "OWNER"], [viewerId, "VIEWER"]] as const) {
      await db.user.create({ data: { id, email: `${id}@example.invalid`, name: id, role } });
      await db.adminSession.create({ data: { id: `session-${id}`, userId: id, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    }
    await db.agentIdentity.create({ data: { id: "alaminn-agent", slug: "alaminn", displayName: "ALAMINN Agent" } });

    const cookieFor = async (userId: string, role: string) => {
      const token = await createToken(userId, role, { sessionId: `session-${userId}`, email: `${userId}@example.invalid`, name: userId });
      return `${AUTH_COOKIE}=${token}`;
    };
    const ownerCookie = await cookieFor(ownerId, "OWNER");
    const otherCookie = await cookieFor(otherOwnerId, "OWNER");
    const viewerCookie = await cookieFor(viewerId, "VIEWER");
    const request = (url: string, cookie: string, method = "GET", body?: unknown) => new NextRequest(url, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const context = (id: string) => ({ params: Promise.resolve({ id }) });

    expect((await listKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", ownerCookie))).status).toBe(200);
    const deniedCreate = await createKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", viewerCookie, "POST", {
      title: "Not authorized",
      content: "This viewer must not add a private Agent reference.",
    }));
    expect(deniedCreate.status).toBe(403);

    const created = await createKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", ownerCookie, "POST", {
      title: "Scholarship handbook",
      sourceLabel: "Owner-provided guide",
      language: "en",
      content: "Eligible applicants can receive tuition funding through the scholarship. The award does not cover travel costs.",
    }));
    expect(created.status).toBe(201);
    const document = (await created.json()).data.document as { id: string; userId?: string; title: string; content: string; sourceLabel: string };
    documentIds.push(document.id);
    expect(document).toMatchObject({
      title: "Scholarship handbook",
      sourceLabel: "Owner-provided guide",
      content: "Eligible applicants can receive tuition funding through the scholarship. The award does not cover travel costs.",
    });
    expect(document.userId).toBeUndefined();

    const ownList = await listKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", ownerCookie));
    expect((await ownList.json()).data.documents).toHaveLength(1);
    const otherList = await listKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", otherCookie));
    expect((await otherList.json()).data.documents).toHaveLength(0);

    const ownRead = await getKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, ownerCookie), context(document.id));
    expect((await ownRead.json()).data.document.content).toContain("tuition funding");
    expect((await getKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, otherCookie), context(document.id))).status).toBe(404);

    const crossOwnerUpdate = await updateKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, otherCookie, "PATCH", {
      content: "Attempt to replace another owner's knowledge document with unrelated text.",
    }), context(document.id));
    expect(crossOwnerUpdate.status).toBe(404);
    expect((await db.agentKnowledgeDocument.findUnique({ where: { id: document.id } }))?.content).toContain("tuition funding");
    const crossOwnerDelete = await deleteKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, otherCookie, "DELETE"), context(document.id));
    expect(crossOwnerDelete.status).toBe(404);

    const matches = await retrieveAgentKnowledge(ownerId, "Which tuition funding does the scholarship provide?", 4);
    expect(matches.map((match) => match.id)).toEqual([document.id]);
    expect(matches[0].excerpt).toContain("tuition funding");
    expect(await retrieveAgentKnowledge(otherOwnerId, "Which tuition funding does the scholarship provide?", 4)).toEqual([]);

    const update = await updateKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, ownerCookie, "PATCH", {
      title: "Updated scholarship handbook",
      content: "Eligible applicants receive tuition support from the revised scholarship. Housing expenses are not included.",
    }), context(document.id));
    expect(update.status).toBe(200);
    expect((await update.json()).data.document).toMatchObject({ title: "Updated scholarship handbook", sourceLabel: "Owner-provided guide" });
    expect((await retrieveAgentKnowledge(ownerId, "revised scholarship tuition support", 4)).map((match) => match.id)).toEqual([document.id]);

    const oversize = await createKnowledge(request("http://localhost/api/v1/admin/ai-chat/knowledge", ownerCookie, "POST", {
      title: "Too large",
      content: `This document is oversized. ${"x".repeat(20_000)}`,
    }));
    expect(oversize.status).toBe(400);

    const deleted = await deleteKnowledge(request(`http://localhost/api/v1/admin/ai-chat/knowledge/${document.id}`, ownerCookie, "DELETE"), context(document.id));
    expect(deleted.status).toBe(200);
    expect(await db.agentKnowledgeDocument.findUnique({ where: { id: document.id } })).toBeNull();
    expect(await retrieveAgentKnowledge(ownerId, "revised scholarship tuition support", 4)).toEqual([]);
  });
});
