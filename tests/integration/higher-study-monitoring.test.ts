import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/uci/source-fetch", () => ({
  fetchApprovedSource: vi.fn(async () => {
    throw new Error("HTTP 503");
  }),
}));
vi.mock("@/lib/higher-study/intelligence/robots", () => ({
  INTELLIGENCE_USER_AGENT: "test-agent",
  canFetch: vi.fn(async () => ({ allowed: true, certainty: "known", crawlDelayMs: 0, robotsUrl: "https://failing.example/robots.txt" })),
}));

import { db } from "@/lib/db";
import { runMonitoringCycle } from "@/lib/higher-study/monitoring/runner";

/**
 * The weekly change monitor against a disposable SQLite database. The source
 * fetch always fails, which is the case that used to add a new review item
 * every week for the same source.
 */
afterAll(async () => {
  await db.$disconnect();
  rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
});

beforeEach(async () => {
  await db.higherStudyMonitoringRun.deleteMany();
});

describe("weekly change monitor", () => {
  it("keeps one open review item per failing source across cycles", async () => {
    const source = await db.higherStudySourceRecord.create({
      data: {
        id: "failing-source",
        url: "https://failing.example/programme",
        active: true,
        entityType: "course",
        entityId: "course-x",
        title: "Programme page",
      },
    });

    const first = await runMonitoringCycle(10);
    const second = await runMonitoringCycle(10);

    expect(first).toMatchObject({ checked: 0, failed: 1, changes: 0 });
    expect(first.skipped).toBeUndefined();
    // An immediate re-run reuses the window instead of being refused or duplicated.
    expect(second.runId).toBe(first.runId);
    expect(second.skipped).toBeUndefined();

    const items = await db.higherStudyDataChange.findMany({ where: { sourceId: source.id } });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ changeType: "SOURCE_UNAVAILABLE", status: "needs-review" });
    expect(items[0].aiSummary).toContain("HTTP 503");
    expect(await db.higherStudySourceRecord.findUnique({ where: { id: source.id } })).toMatchObject({
      failCount: 2,
      lastStatus: "unavailable",
    });
    expect(await db.higherStudyMonitoringRun.findUnique({ where: { id: first.runId } })).toMatchObject({
      status: "completed",
      sourcesChecked: 0,
      sourcesFailed: 1,
      error: null,
    });
  });

  it("records a failed run when the cycle cannot start", async () => {
    await expect(runMonitoringCycle(Number.NaN)).rejects.toThrow();

    const runs = await db.higherStudyMonitoringRun.findMany();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("failed");
    expect(runs[0].error).toBeTruthy();
    expect(runs[0].completedAt).toBeInstanceOf(Date);
  });
});
