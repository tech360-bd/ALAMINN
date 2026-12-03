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

import { db } from "@/lib/db";
import {
  CYCLE_LOCK_WINDOW_MS,
  acquireMonitoringCycle,
  completeMonitoringCycle,
  cycleWindowId,
  failMonitoringCycle,
} from "@/lib/higher-study/monitoring/cycle-lock";
import { detectConflictsForEntity, resolveConflict } from "@/lib/higher-study/intelligence/conflicts";
import { runIntelligenceCycle } from "@/lib/higher-study/intelligence/pipeline";
import { runStalenessSweep } from "@/lib/higher-study/intelligence/stale";

/**
 * Database-backed contract for the weekly Higher-Study intelligence cycle:
 * the shared lock, conflict decisions, and the staleness sweep. Runs against
 * a disposable SQLite database created from the real migrations.
 */
const NOW = new Date("2026-12-03T10:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

afterAll(async () => {
  await db.$disconnect();
  rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
});

describe("shared monitoring cycle lock", () => {
  beforeEach(async () => {
    await db.higherStudyMonitoringRun.deleteMany();
  });

  it("lets exactly one of two concurrent callers into a window", async () => {
    const [first, second] = await Promise.all([acquireMonitoringCycle(NOW), acquireMonitoringCycle(NOW)]);

    expect([first, second].filter((lock) => lock.ok)).toHaveLength(1);
    expect([first, second].filter((lock) => !lock.ok)).toEqual([
      { ok: false, runId: cycleWindowId(NOW), reason: "run_already_in_progress" },
    ]);
    expect(await db.higherStudyMonitoringRun.findMany({ where: { status: "running" } })).toHaveLength(1);
  });

  it("refuses a second caller while the window's run is in progress", async () => {
    const first = await acquireMonitoringCycle(NOW);
    expect(first).toEqual({ ok: true, runId: cycleWindowId(NOW) });

    const lock = await acquireMonitoringCycle(new Date(NOW.getTime() + 60_000));

    expect(lock).toEqual({ ok: false, runId: cycleWindowId(NOW), reason: "run_already_in_progress" });
  });

  it("recycles a finished window for an immediate re-run and resets its counters", async () => {
    const lock = await acquireMonitoringCycle(NOW);
    if (!lock.ok) throw new Error("expected the lock to be free");
    await completeMonitoringCycle(lock.runId, { sourcesChecked: 3, sourcesFailed: 1, changesDetected: 2 });

    const again = await acquireMonitoringCycle(NOW);

    expect(again).toEqual({ ok: true, runId: lock.runId });
    expect(await db.higherStudyMonitoringRun.findUnique({ where: { id: lock.runId } })).toMatchObject({
      status: "running",
      sourcesChecked: 0,
      sourcesFailed: 0,
      changesDetected: 0,
      error: null,
      completedAt: null,
    });
  });

  it("releases a failed run and records why it failed", async () => {
    const lock = await acquireMonitoringCycle(NOW);
    if (!lock.ok) throw new Error("expected the lock to be free");

    await failMonitoringCycle(lock.runId, new Error("registry unavailable"));

    expect(await db.higherStudyMonitoringRun.findUnique({ where: { id: lock.runId } })).toMatchObject({
      status: "failed",
      error: "registry unavailable",
    });
    expect(await acquireMonitoringCycle(NOW)).toEqual({ ok: true, runId: lock.runId });
  });

  it("ignores a stale running row from an earlier window but honours a recent one", async () => {
    const later = new Date(NOW.getTime() + CYCLE_LOCK_WINDOW_MS);
    const abandoned = new Date(later.getTime() - 3.5 * 60 * 60 * 1000);
    const recent = new Date(later.getTime() - 60 * 60 * 1000);
    for (const startedAt of [abandoned, recent]) {
      await db.higherStudyMonitoringRun.create({ data: { id: cycleWindowId(startedAt), status: "running", startedAt } });
    }

    const lock = await acquireMonitoringCycle(later);

    expect(lock).toEqual({ ok: false, runId: cycleWindowId(recent), reason: "run_already_in_progress" });
    // Two hours later both rows are stale and no longer block.
    expect((await acquireMonitoringCycle(new Date(later.getTime() + CYCLE_LOCK_WINDOW_MS))).ok).toBe(true);
  });
});

describe("intelligence cycle", () => {
  beforeEach(async () => {
    await db.higherStudyMonitoringRun.deleteMany();
  });

  it("records a failed run instead of leaving it in progress", async () => {
    await db.$executeRawUnsafe(
      "CREATE TRIGGER reject_source_org BEFORE INSERT ON HigherStudySourceOrg " +
        "BEGIN SELECT RAISE(ABORT, 'registry unavailable'); END",
    );
    try {
      await expect(runIntelligenceCycle(0)).rejects.toThrow();
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS reject_source_org");
    }

    const run = await db.higherStudyMonitoringRun.findUnique({ where: { id: cycleWindowId(new Date()) } });
    expect(run).toMatchObject({ status: "failed" });
    expect(run?.error).toMatch(/higherStudySourceOrg|registry unavailable/);
    expect(run?.completedAt).toBeInstanceOf(Date);
    expect(await db.higherStudyMonitoringRun.count({ where: { status: "running" } })).toBe(0);
  });

  it("completes an empty cycle and lets an immediate re-run reuse the window", async () => {
    await db.higherStudyMonitoringRun.deleteMany();

    const first = await runIntelligenceCycle(0);
    const second = await runIntelligenceCycle(0);

    expect(first.skipped).toBeUndefined();
    expect(second.skipped).toBeUndefined();
    expect(second.runId).toBe(first.runId);
    expect(await db.higherStudyMonitoringRun.findUnique({ where: { id: first.runId } })).toMatchObject({
      status: "completed",
      error: null,
    });
    // The window key is the row id, so a re-run never adds a second row.
    expect(await db.higherStudyMonitoringRun.count()).toBe(1);
  });
});

describe("cross-source conflict decisions", () => {
  const createEvidence = (data: {
    entityId: string;
    sourceUrl: string;
    sourceLevel: string;
    normalisedValue: string;
    status?: string;
  }) =>
    db.higherStudyEvidence.create({
      data: {
        entityType: "course",
        field: "ieltsRequirement",
        sourceType: "university-course",
        lastCheckedAt: NOW,
        ...data,
      },
    });

  it("keeps a human decision: nothing reopens while the decided candidates stand", async () => {
    const official = await createEvidence({
      entityId: "course-decided",
      sourceUrl: "https://uni.example/ielts",
      sourceLevel: "L1_OFFICIAL",
      normalisedValue: "6.5",
      status: "OFFICIAL_SOURCE_VERIFIED",
    });
    const aggregator = await createEvidence({
      entityId: "course-decided",
      sourceUrl: "https://aggregator.example/ielts",
      sourceLevel: "L2_DISCOVERY",
      normalisedValue: "7.0",
      status: "SOURCE_CHECK_REQUIRED",
    });

    const [opened] = await detectConflictsForEntity("course", "course-decided", "ieltsRequirement");
    expect(opened.created).toBe(true);
    expect((await db.higherStudyEvidence.findUnique({ where: { id: official.id } }))?.status).toBe("CONFLICTING_INFORMATION");
    expect(await db.higherStudyReviewTask.count({ where: { refId: opened.conflictId, status: "pending" } })).toBe(1);

    const decision = await resolveConflict(opened.conflictId, "https://uni.example/ielts", "reviewer-1", "The official page states 6.5.");
    expect(decision).toEqual({ ok: true, chosenStatus: "OFFICIAL_SOURCE_VERIFIED" });

    // The next collection and the next weekly sweep both re-run detection.
    expect(await detectConflictsForEntity("course", "course-decided", "ieltsRequirement")).toEqual([]);

    expect(await db.higherStudyConflict.count({ where: { entityType: "course", entityId: "course-decided", status: "open" } })).toBe(0);
    expect(await db.higherStudyConflict.count({ where: { entityType: "course", entityId: "course-decided" } })).toBe(1);
    expect((await db.higherStudyEvidence.findUnique({ where: { id: official.id } }))?.status).toBe("OFFICIAL_SOURCE_VERIFIED");
    expect((await db.higherStudyEvidence.findUnique({ where: { id: aggregator.id } }))?.status).toBe("CONFLICTING_INFORMATION");
    expect(await db.higherStudyReviewTask.count({ where: { refId: opened.conflictId, status: "pending" } })).toBe(0);
    expect(await resolveConflict(opened.conflictId, "https://uni.example/ielts", "reviewer-2", "Second decision.")).toEqual({
      ok: false,
      error: "conflict already resolved",
    });
  });

  it("opens a new conflict when a value appears that the decision never saw", async () => {
    const decided = await db.higherStudyConflict.findFirstOrThrow({
      where: { entityType: "course", entityId: "course-decided", status: "resolved" },
    });
    const third = await createEvidence({
      entityId: "course-decided",
      sourceUrl: "https://agency.example/ielts",
      sourceLevel: "L3_CREDIBLE",
      normalisedValue: "7.5",
      status: "SOURCE_CHECK_REQUIRED",
    });

    const reopened = await detectConflictsForEntity("course", "course-decided", "ieltsRequirement");

    expect(reopened).toHaveLength(1);
    expect(reopened[0].created).toBe(true);
    expect(reopened[0].conflictId).not.toBe(decided.id);
    const conflict = await db.higherStudyConflict.findUniqueOrThrow({ where: { id: reopened[0].conflictId } });
    expect(JSON.parse(conflict.candidates)).toHaveLength(3);
    for (const row of await db.higherStudyEvidence.findMany({ where: { entityType: "course", entityId: "course-decided" } })) {
      expect(row.status).toBe("CONFLICTING_INFORMATION");
    }
    expect((await db.higherStudyEvidence.findUnique({ where: { id: third.id } }))?.status).toBe("CONFLICTING_INFORMATION");
    expect(await db.higherStudyReviewTask.count({ where: { refId: reopened[0].conflictId, status: "pending" } })).toBe(1);
  });

  it("releases flagged rows and closes the task when the sources converge", async () => {
    const official = await createEvidence({
      entityId: "course-converged",
      sourceUrl: "https://uni.example/ielts",
      sourceLevel: "L1_OFFICIAL",
      normalisedValue: "6.5",
      status: "OFFICIAL_SOURCE_VERIFIED",
    });
    const aggregator = await createEvidence({
      entityId: "course-converged",
      sourceUrl: "https://aggregator.example/ielts",
      sourceLevel: "L2_DISCOVERY",
      normalisedValue: "7.0",
      status: "SOURCE_CHECK_REQUIRED",
    });
    const [opened] = await detectConflictsForEntity("course", "course-converged", "ieltsRequirement");
    await db.higherStudyEvidence.update({ where: { id: aggregator.id }, data: { normalisedValue: "6.5" } });

    expect(await detectConflictsForEntity("course", "course-converged", "ieltsRequirement")).toEqual([]);

    expect(await db.higherStudyConflict.findUnique({ where: { id: opened.conflictId } })).toMatchObject({ status: "dismissed" });
    expect(await db.higherStudyReviewTask.count({ where: { refId: opened.conflictId, status: "pending" } })).toBe(0);
    // Each row returns to the status a fresh collection of its level gives it.
    expect((await db.higherStudyEvidence.findUnique({ where: { id: official.id } }))?.status).toBe("OFFICIAL_SOURCE_VERIFIED");
    expect((await db.higherStudyEvidence.findUnique({ where: { id: aggregator.id } }))?.status).toBe("SOURCE_CHECK_REQUIRED");
  });

  it("releases a lone flagged row but leaves an open conflict for a human", async () => {
    const official = await createEvidence({
      entityId: "course-lone",
      sourceUrl: "https://uni.example/ielts",
      sourceLevel: "L1_OFFICIAL",
      normalisedValue: "6.5",
      status: "OFFICIAL_SOURCE_VERIFIED",
    });
    const aggregator = await createEvidence({
      entityId: "course-lone",
      sourceUrl: "https://aggregator.example/ielts",
      sourceLevel: "L2_DISCOVERY",
      normalisedValue: "7.0",
      status: "SOURCE_CHECK_REQUIRED",
    });
    const [opened] = await detectConflictsForEntity("course", "course-lone", "ieltsRequirement");
    await db.higherStudyEvidence.delete({ where: { id: aggregator.id } });

    expect(await detectConflictsForEntity("course", "course-lone", "ieltsRequirement")).toEqual([]);

    expect((await db.higherStudyEvidence.findUnique({ where: { id: official.id } }))?.status).toBe("OFFICIAL_SOURCE_VERIFIED");
    expect(await db.higherStudyConflict.findUnique({ where: { id: opened.conflictId } })).toMatchObject({ status: "open" });
  });
});

describe("staleness sweep", () => {
  it("marks stale rows that sit behind a full page of fresh rows", async () => {
    const fresh = Array.from({ length: 500 }, (_, index) => ({
      entityType: "course",
      entityId: `fresh-${index}`,
      field: "tuitionFeeSightings",
      sourceLevel: "L1_OFFICIAL",
      sourceUrl: `https://uni.example/fresh-${index}`,
      normalisedValue: "£10,000",
      status: "OFFICIAL_SOURCE_VERIFIED",
      lastCheckedAt: NOW,
    }));
    const stale = Array.from({ length: 120 }, (_, index) => ({
      entityType: "course",
      entityId: `stale-${index}`,
      field: "tuitionFeeSightings",
      sourceLevel: "L1_OFFICIAL",
      sourceUrl: `https://uni.example/stale-${index}`,
      normalisedValue: "£12,000",
      status: "OFFICIAL_SOURCE_VERIFIED",
      lastCheckedAt: new Date(NOW.getTime() - 30 * DAY),
    }));
    await db.higherStudyEvidence.createMany({ data: [...fresh, ...stale] });

    const result = await runStalenessSweep(NOW);

    expect(result.outdated).toBe(120);
    expect(await db.higherStudyEvidence.count({ where: { entityId: { startsWith: "stale-" }, status: "OUTDATED" } })).toBe(120);
    expect(await db.higherStudyEvidence.count({ where: { entityId: { startsWith: "fresh-" }, status: "OUTDATED" } })).toBe(0);
    expect(await db.higherStudyReviewTask.count({ where: { type: "review-outdated", refType: "evidence", status: "pending" } })).toBe(120);
  });

  it("leaves a row that was re-checked while the sweep was running alone", async () => {
    const row = await db.higherStudyEvidence.create({
      data: {
        entityType: "course",
        entityId: "rechecked",
        field: "ieltsRequirement",
        sourceLevel: "L1_OFFICIAL",
        sourceUrl: "https://uni.example/rechecked",
        normalisedValue: "6.5",
        status: "OFFICIAL_SOURCE_VERIFIED",
        lastCheckedAt: new Date(NOW.getTime() - 30 * DAY),
      },
    });
    // The collector refreshes the row after the sweep read it.
    type UpdateMany = typeof db.higherStudyEvidence.updateMany;
    const originalUpdateMany = db.higherStudyEvidence.updateMany.bind(db.higherStudyEvidence);
    const spy = vi.spyOn(db.higherStudyEvidence, "updateMany").mockImplementationOnce(((args: Parameters<UpdateMany>[0]) =>
      db.higherStudyEvidence
        .update({ where: { id: row.id }, data: { lastCheckedAt: NOW } })
        .then(() => originalUpdateMany(args))) as unknown as UpdateMany);
    try {
      const result = await runStalenessSweep(NOW);
      expect(result.outdated).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect((await db.higherStudyEvidence.findUnique({ where: { id: row.id } }))?.status).toBe("OFFICIAL_SOURCE_VERIFIED");
  });

  it("walks every failing source, not only the first page", async () => {
    await db.higherStudySourceRecord.createMany({
      data: Array.from({ length: 150 }, (_, index) => ({
        id: `failing-${String(index).padStart(3, "0")}`,
        url: `https://failing.example/${index}`,
        active: true,
        failCount: 3,
      })),
    });
    await db.higherStudyEvidence.createMany({
      data: Array.from({ length: 150 }, (_, index) => ({
        entityType: "course",
        entityId: `failing-course-${index}`,
        field: "pageTitle",
        sourceLevel: "L2_DISCOVERY",
        sourceUrl: `https://failing.example/${index}`,
        normalisedValue: "Course page",
        status: "DISCOVERED",
        lastCheckedAt: NOW,
      })),
    });

    const result = await runStalenessSweep(NOW);

    expect(result.unavailable).toBe(150);
    expect(await db.higherStudyEvidence.count({ where: { entityId: { startsWith: "failing-course-" }, status: "UNAVAILABLE" } })).toBe(150);
    expect(await db.higherStudyReviewTask.count({ where: { type: "review-outdated", refType: "source-record" } })).toBe(150);
  });

  it("walks every catalogue record that is missing an official URL", async () => {
    await db.higherStudyCountry.create({ data: { id: "country-gaps", slug: "gaps", name: "Gapland" } });
    await db.higherStudyUniversity.createMany({
      data: Array.from({ length: 260 }, (_, index) => ({
        id: `gap-uni-${String(index).padStart(3, "0")}`,
        slug: `gap-uni-${index}`,
        officialName: `Gap University ${index}`,
        countryId: "country-gaps",
      })),
    });
    await db.higherStudyCourse.createMany({
      data: Array.from({ length: 350 }, (_, index) => ({
        id: `gap-course-${String(index).padStart(3, "0")}`,
        slug: `gap-course-${index}`,
        title: `Gap Course ${index}`,
        universityId: `gap-uni-${String(index % 260).padStart(3, "0")}`,
        studyLevel: "masters",
      })),
    });

    const result = await runStalenessSweep(NOW);

    expect(result.missingOfficialUrl).toBe(610);
    expect(await db.higherStudyReviewTask.count({ where: { type: "check-missing-official-url", refType: "university" } })).toBe(260);
    expect(await db.higherStudyReviewTask.count({ where: { type: "check-missing-official-url", refType: "course" } })).toBe(350);
  });
});
