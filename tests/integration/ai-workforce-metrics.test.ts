import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { WORKFORCE_REGISTRY } from "@/lib/agent/workforce-registry";
import { GET as workforceMetrics } from "@/app/api/v1/admin/ai-workforce/metrics/route";

describe("AI Workforce performance metrics endpoint", () => {
  const userIds: string[] = [];
  const taskIds: string[] = [];

  afterAll(async () => {
    await db.aiTask.deleteMany({ where: { id: { in: taskIds } } });
    await db.adminSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("reports honest per-agent counters and refuses unauthorized callers", async () => {
    const ownerId = `workforce-metrics-owner-${randomUUID().replaceAll("-", "")}`;
    const viewerId = `workforce-metrics-viewer-${randomUUID().replaceAll("-", "")}`;
    userIds.push(ownerId, viewerId);
    await db.user.create({ data: { id: ownerId, email: `${ownerId}@example.invalid`, name: "Metrics Owner", role: "OWNER" } });
    await db.user.create({ data: { id: viewerId, email: `${viewerId}@example.invalid`, name: "Metrics Viewer", role: "VIEWER" } });
    await db.adminSession.createMany({
      data: [ownerId, viewerId].map((id) => ({ id: `session-${id}`, userId: id, expiresAt: new Date(Date.now() + 60 * 60_000) })),
    });
    const ownerToken = await createToken(ownerId, "OWNER", { sessionId: `session-${ownerId}`, email: `${ownerId}@example.invalid`, name: "Metrics Owner" });
    const viewerToken = await createToken(viewerId, "VIEWER", { sessionId: `session-${viewerId}`, email: `${viewerId}@example.invalid`, name: "Metrics Viewer" });

    const agent = WORKFORCE_REGISTRY.find((entry) => entry.id === "chief-of-staff")!;
    const rows = [
      { workflow: agent.workflow, status: "awaiting-approval", approvalRequired: true },
      { workflow: agent.workflow, status: "delivered", approvalRequired: true },
      { workflow: "growth-engineering-ai", status: "failed", approvalRequired: true },
    ];
    for (const [index, row] of rows.entries()) {
      const rowId = `metric-task-${randomUUID().replaceAll("-", "")}`;
      taskIds.push(rowId);
      await db.aiTask.create({
        data: {
          id: rowId,
          requesterId: ownerId,
          workflow: row.workflow,
          objective: `Metrics fixture ${index}`,
          prompt: `Metrics fixture prompt ${index}`,
          status: row.status,
          approvalRequired: row.approvalRequired,
          completedAt: index === 1 ? new Date() : null,
        },
      });
    }

    const authed = (path: string) =>
      workforceMetrics(new NextRequest(`http://localhost/api/v1/admin/ai-workforce/metrics${path}`, { headers: { cookie: `${AUTH_COOKIE}=${ownerToken}` } }));

    const unauthenticated = await workforceMetrics(new NextRequest("http://localhost/api/v1/admin/ai-workforce/metrics"));
    expect(unauthenticated.status).toBe(401);

    const viewer = await workforceMetrics(new NextRequest("http://localhost/api/v1/admin/ai-workforce/metrics", { headers: { cookie: `${AUTH_COOKIE}=${viewerToken}` } }));
    expect(viewer.status).toBe(403);

    const full = await authed("");
    expect(full.status).toBe(200);
    const fullBody = (await full.json()) as { data: { agents: Array<{ id: string; workflow: string; tasks: number; awaitingApproval: number; delivered: number; failed: number }> } };
    expect(fullBody.data.agents).toHaveLength(25);
    const chief = fullBody.data.agents.find((entry) => entry.id === "chief-of-staff");
    expect(chief).toMatchObject({ tasks: 2, awaitingApproval: 1, delivered: 1 });
    expect(fullBody.data.agents.find((entry) => entry.workflow === "growth-engineering-ai")).toMatchObject({ tasks: 1, failed: 1 });
    // No credentials or provider payloads in the envelope.
    const serialized = JSON.stringify(fullBody);
    expect(serialized).not.toMatch(/apiKey|secret|provider|token/i);

    const single = await authed(`?agent=${encodeURIComponent("chief-of-staff")}`);
    expect(single.status).toBe(200);
    const singleBody = (await single.json()) as { data: { agent: { id: string; awaitingApproval: number; delivered: number } } };
    expect(singleBody.data.agent.id).toBe("chief-of-staff");
    expect(singleBody.data.agent.awaitingApproval).toBe(1);
    expect(singleBody.data.agent.delivered).toBe(1);

    const unknown = await authed("?agent=not-a-real-specialist");
    expect(unknown.status).toBe(404);

    const domains = await authed("?summary=domains");
    expect(domains.status).toBe(200);
    const domainsBody = (await domains.json()) as { data: { domains: Array<{ domain: string; agents: number }> } };
    expect(domainsBody.data.domains.map((entry) => entry.domain).sort()).toEqual([
      "Executive Office",
      "Intelligence",
      "Marketing",
      "Operations",
      "Sales",
      "Technology",
    ]);
    expect(domainsBody.data.domains.reduce((sum, entry) => sum + entry.agents, 0)).toBe(25);
  });
});
