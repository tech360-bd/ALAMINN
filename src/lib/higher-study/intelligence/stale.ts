/**
 * Staleness, unavailability and missing-source sweeps (module spec §4, §8):
 *  - evidence whose lastCheckedAt exceeds the per-level re-check policy →
 *    OUTDATED + re-check task
 *  - sources failing repeatedly → UNAVAILABLE evidence + failed-job review
 *  - catalogue records without an official source URL → review task
 * A record is never described as current merely because it exists.
 */
import { db } from "@/lib/db";

/** Level 1 facts are re-checked weekly; Level 2/3 monthly. */
export const STALE_POLICY_DAYS: Record<string, number> = {
  L1_OFFICIAL: 7,
  L2_DISCOVERY: 30,
  L3_CREDIBLE: 30,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_POLICY_DAYS = 30;
const CHECKABLE_STATUSES = ["DISCOVERED", "SOURCE_CHECK_REQUIRED", "OFFICIAL_SOURCE_VERIFIED", "APPROVED_FOR_PUBLICATION"];
const PAGE_SIZE = 500;
const SOURCE_PAGE_SIZE = 100;
const GAP_PAGE_SIZE = 200;
/** Each sweep is bounded, but never bounded to the same first page every week. */
const MAX_PAGES = 20;

export function isStale(lastCheckedAt: Date | null, sourceLevel: string, now = new Date()): boolean {
  if (!lastCheckedAt) return false; // never checked → collection pipeline handles it
  const days = STALE_POLICY_DAYS[sourceLevel] ?? DEFAULT_POLICY_DAYS;
  return now.getTime() - lastCheckedAt.getTime() > days * DAY_MS;
}

export interface SweepResult {
  outdated: number;
  unavailable: number;
  missingOfficialUrl: number;
  reviewTasks: number;
}

function staleCutoff(sourceLevel: string, now: Date): Date {
  const days = STALE_POLICY_DAYS[sourceLevel] ?? DEFAULT_POLICY_DAYS;
  return new Date(now.getTime() - days * DAY_MS);
}

/** Only rows whose re-check window has passed, oldest first. */
function staleEvidenceWhere(now: Date) {
  const l1Cutoff = staleCutoff("L1_OFFICIAL", now);
  const otherCutoff = staleCutoff("L2_DISCOVERY", now);
  return {
    status: { in: CHECKABLE_STATUSES },
    OR: [
      { sourceLevel: "L1_OFFICIAL", lastCheckedAt: { lt: l1Cutoff } },
      { sourceLevel: { in: ["L2_DISCOVERY", "L3_CREDIBLE"] }, lastCheckedAt: { lt: otherCutoff } },
      { sourceLevel: { notIn: ["L1_OFFICIAL", "L2_DISCOVERY", "L3_CREDIBLE"] }, lastCheckedAt: { lt: otherCutoff } },
    ],
  };
}

export async function runStalenessSweep(now = new Date()): Promise<SweepResult> {
  const result: SweepResult = { outdated: 0, unavailable: 0, missingOfficialUrl: 0, reviewTasks: 0 };

  // 1) Mark evidence whose source level's re-check window has passed. The
  //    query asks for stale rows only and walks them oldest first: an
  //    unfiltered first page would re-read the same fresh rows every week and
  //    never reach a stale row behind them.
  for (let page = 0; page < MAX_PAGES; page++) {
    const evidence = await db.higherStudyEvidence.findMany({
      where: staleEvidenceWhere(now),
      orderBy: [{ lastCheckedAt: "asc" }, { id: "asc" }],
      select: { id: true, entityType: true, entityId: true, field: true, lastCheckedAt: true, sourceLevel: true, status: true },
      take: PAGE_SIZE,
    });
    for (const e of evidence) {
      if (!isStale(e.lastCheckedAt, e.sourceLevel, now)) continue;
      const updated = await db.higherStudyEvidence.updateMany({
        // A row re-checked while this sweep runs keeps its fresh status.
        where: { id: e.id, status: { in: CHECKABLE_STATUSES }, lastCheckedAt: e.lastCheckedAt },
        data: { status: "OUTDATED" },
      });
      if (updated.count > 0) {
        result.outdated++;
        const task = await db.higherStudyReviewTask.upsert({
          where: { type_refType_refId: { type: "review-outdated", refType: "evidence", refId: e.id } },
          create: {
            type: "review-outdated",
            refType: "evidence",
            refId: e.id,
            title: `Outdated ${e.field} evidence (${e.sourceLevel})`,
            detail: `Evidence for ${e.entityType} ${e.entityId} field "${e.field}" was last checked more than ${STALE_POLICY_DAYS[e.sourceLevel] ?? DEFAULT_POLICY_DAYS} days ago and is marked OUTDATED. Re-run collection from ${e.sourceLevel === "L1_OFFICIAL" ? "the official source" : "an official source"} to restore it.`,
            priority: "LOW",
          },
          update: { status: "pending" },
        });
        if (task) result.reviewTasks++;
      }
    }
    if (evidence.length < PAGE_SIZE) break;
  }

  // 2) Sources with repeated failures → evidence UNAVAILABLE + review. Every
  //    failing source is visited, not only the first page: a failing source
  //    stays in this set until it succeeds again.
  let sourceCursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const failing = await db.higherStudySourceRecord.findMany({
      where: { active: true, failCount: { gte: 3 } },
      orderBy: { id: "asc" },
      take: SOURCE_PAGE_SIZE,
      ...(sourceCursor ? { cursor: { id: sourceCursor }, skip: 1 } : {}),
    });
    if (!failing.length) break;
    for (const src of failing) {
      const updated = await db.higherStudyEvidence.updateMany({
        where: { sourceUrl: src.url, status: { notIn: ["UNAVAILABLE", "CONFLICTING_INFORMATION", "HUMAN_REVIEW_REQUIRED"] } },
        data: { status: "UNAVAILABLE" },
      });
      if (updated.count > 0) {
        result.unavailable += updated.count;
        await db.higherStudyReviewTask.upsert({
          where: { type_refType_refId: { type: "review-outdated", refType: "source-record", refId: src.id } },
          create: {
            type: "review-outdated",
            refType: "source-record",
            refId: src.id,
            title: "Source repeatedly unavailable",
            detail: `Source ${src.url} failed ${src.failCount} times. Related evidence is marked UNAVAILABLE (never deleted). Decide: retry later, retire the source, or find an alternative official source.`,
            priority: "HIGH",
          },
          update: { status: "pending" },
        });
        result.reviewTasks++;
      }
    }
    sourceCursor = failing[failing.length - 1].id;
    if (failing.length < SOURCE_PAGE_SIZE) break;
  }

  // 3) Catalogue records without an official source URL → review task (gap
  //    list). A record stays in this set until a human adds the URL, so the
  //    whole set is walked.
  let universityCursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const unis = await db.higherStudyUniversity.findMany({
      where: { officialSourceUrl: null },
      orderBy: { id: "asc" },
      select: { id: true, officialName: true },
      take: GAP_PAGE_SIZE,
      ...(universityCursor ? { cursor: { id: universityCursor }, skip: 1 } : {}),
    });
    if (!unis.length) break;
    for (const u of unis) {
      await db.higherStudyReviewTask.upsert({
        where: { type_refType_refId: { type: "check-missing-official-url", refType: "university", refId: u.id } },
        create: {
          type: "check-missing-official-url",
          refType: "university",
          refId: u.id,
          title: `University missing official source URL: ${u.officialName}`,
          detail: "No official university URL on record, so its facts cannot be verified against a Level 1 source. Add the official URL before treating any fact as verified.",
          priority: "MEDIUM",
        },
        update: {},
      });
      result.missingOfficialUrl++;
      result.reviewTasks++;
    }
    universityCursor = unis[unis.length - 1].id;
    if (unis.length < GAP_PAGE_SIZE) break;
  }

  let courseCursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const courses = await db.higherStudyCourse.findMany({
      where: { officialSourceUrl: null },
      orderBy: { id: "asc" },
      select: { id: true, title: true },
      take: GAP_PAGE_SIZE,
      ...(courseCursor ? { cursor: { id: courseCursor }, skip: 1 } : {}),
    });
    if (!courses.length) break;
    for (const c of courses) {
      await db.higherStudyReviewTask.upsert({
        where: { type_refType_refId: { type: "check-missing-official-url", refType: "course", refId: c.id } },
        create: {
          type: "check-missing-official-url",
          refType: "course",
          refId: c.id,
          title: `Course missing official source URL: ${c.title}`,
          detail: "No official course URL on record, so its facts cannot be verified against a Level 1 source. Add the official URL before treating any fact as verified.",
          priority: "MEDIUM",
        },
        update: {},
      });
      result.missingOfficialUrl++;
      result.reviewTasks++;
    }
    courseCursor = courses[courses.length - 1].id;
    if (courses.length < GAP_PAGE_SIZE) break;
  }
  return result;
}
