/**
 * Cross-source conflict detection (module spec §3, §4, §8): when two
 * sources disagree about the same fact of the same entity, EVERY candidate
 * value is preserved in a HigherStudyConflict, the affected evidence rows
 * are flagged CONFLICTING_INFORMATION, and a human-review task is opened.
 * The system NEVER silently chooses one value.
 */
import { db } from "@/lib/db";
import type { IntelligenceStatus } from "./statuses";

export interface EvidenceCandidate {
  sourceOrgKey: string | null;
  sourceUrl: string;
  sourceLevel: string;
  originalWording: string | null;
  normalisedValue: string;
  academicYear: string | null;
  collectedAt: string;
}

/** Normalise a value for comparison (case, whitespace, currency symbols kept). */
export function normaliseForComparison(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Status a flagged row returns to once nothing disagrees with it any more:
 * the same status the collector gives a freshly re-collected fact of that
 * level. Releasing is not a choice between values — the values agree.
 */
function releasedStatus(sourceLevel: string): IntelligenceStatus {
  return sourceLevel === "L1_OFFICIAL" ? "OFFICIAL_SOURCE_VERIFIED" : "SOURCE_CHECK_REQUIRED";
}

const OPEN_TASK_STATUSES = ["pending", "in-review"];

/**
 * Detect conflicts between evidence rows for the same entity+field.
 * Returns the conflicts that were created (or already open) — candidates
 * from every source are preserved in each record.
 */
export async function detectConflictsForEntity(
  entityType: string,
  entityId: string,
  field: string
): Promise<{ conflictId: string; created: boolean }[]> {
  return db.$transaction(async (tx) => {
    const rows = await tx.higherStudyEvidence.findMany({
      where: { entityType, entityId, field },
      orderBy: { collectedAt: "desc" },
      take: 50,
    });

    // Group by normalised value; every distinct value = one candidate.
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = normaliseForComparison(row.normalisedValue);
      const bucket = groups.get(key);
      if (bucket) bucket.push(row);
      else groups.set(key, [row]);
    }

    // Nothing disagrees any more: close a stale open conflict and release the
    // rows. A single remaining row has nothing left to conflict with, but an
    // open conflict is left for a human because its other candidates may
    // simply be missing rather than wrong.
    if (rows.length < 2 || groups.size < 2) {
      if (rows.length >= 2) {
        const open = await tx.higherStudyConflict.findFirst({
          where: { entityType, entityId, field, status: "open" },
        });
        if (open) {
          const resolution = "All known sources now agree on the same value after re-collection.";
          await tx.higherStudyConflict.update({
            where: { id: open.id },
            data: { status: "dismissed", resolution, resolvedAt: new Date() },
          });
          await tx.higherStudyReviewTask.updateMany({
            where: { refType: "conflict", refId: open.id, status: { in: OPEN_TASK_STATUSES } },
            data: { status: "resolved", decidedAt: new Date(), resolution },
          });
        }
      }
      for (const status of ["OFFICIAL_SOURCE_VERIFIED", "SOURCE_CHECK_REQUIRED"] as const) {
        const ids = rows
          .filter((row) => row.status === "CONFLICTING_INFORMATION" && releasedStatus(row.sourceLevel) === status)
          .map((row) => row.id);
        if (ids.length) {
          await tx.higherStudyEvidence.updateMany({
            where: { id: { in: ids }, status: "CONFLICTING_INFORMATION" },
            data: { status },
          });
        }
      }
      return [];
    }

    // A human decision stands until a value appears that was not part of it.
    // Without this, every later sweep re-opened the conflict a reviewer had
    // already resolved and un-verified the value they chose.
    const decided = await tx.higherStudyConflict.findFirst({
      where: { entityType, entityId, field, status: "resolved" },
      orderBy: { resolvedAt: "desc" },
    });
    if (decided) {
      let decidedValues: Set<string>;
      try {
        const preserved = JSON.parse(decided.candidates) as EvidenceCandidate[];
        decidedValues = new Set(preserved.map((candidate) => normaliseForComparison(candidate.normalisedValue)));
      } catch {
        decidedValues = new Set([normaliseForComparison(decided.resolvedValue ?? "")]);
      }
      const hasUnseenValue = [...groups.keys()].some((value) => !decidedValues.has(value));
      if (!hasUnseenValue) return [];
    }

    const candidates: EvidenceCandidate[] = rows.map((r) => ({
      sourceOrgKey: r.sourceOrgKey,
      sourceUrl: r.sourceUrl,
      sourceLevel: r.sourceLevel,
      originalWording: r.originalWording,
      normalisedValue: r.normalisedValue,
      academicYear: r.academicYear,
      collectedAt: r.collectedAt.toISOString(),
    }));

    const existing = await tx.higherStudyConflict.findFirst({
      where: { entityType, entityId, field, status: { in: ["open"] } },
    });
    const conflictingIds = rows.map((r) => r.id);
    const conflict = existing
      ? await tx.higherStudyConflict.update({
          where: { id: existing.id },
          data: { candidates: JSON.stringify(candidates), detectedAt: new Date() },
        })
      : await tx.higherStudyConflict.create({
          data: {
            entityType,
            entityId,
            field,
            candidates: JSON.stringify(candidates),
            status: "open",
          },
        });

    // Flag every involved evidence row as CONFLICTING_INFORMATION (legal
    // transition from any status per the state machine; verified rows drop
    // back through review).
    await tx.higherStudyEvidence.updateMany({
      where: { id: { in: conflictingIds } },
      data: { status: "CONFLICTING_INFORMATION" },
    });

    // Open (or refresh) the human-review task — never auto-resolve.
    const title = `Conflicting values for ${entityType} ${field}`;
    const detail = `Sources disagree on "${field}". ${candidates.length} evidence rows across ${groups.size} distinct values are preserved in conflict ${conflict.id}. A human must choose the correct value; the system never selects one automatically.`;
    await tx.higherStudyReviewTask.upsert({
      where: {
        type_refType_refId: { type: "resolve-conflict", refType: "conflict", refId: conflict.id },
      },
      create: {
        type: "resolve-conflict",
        refType: "conflict",
        refId: conflict.id,
        title,
        detail,
        priority: "HIGH",
        status: "pending",
      },
      update: { title, detail, status: "pending" },
    });

    return [{ conflictId: conflict.id, created: !existing }];
  });
}

/**
 * Human resolution: the reviewer picks a value (must match one of the
 * preserved candidates) and every other candidate stays on record. The
 * chosen evidence row is marked OFFICIAL_SOURCE_VERIFIED when it comes
 * from an L1 source; otherwise it stays in human review until an L1
 * source verifies it.
 */
export async function resolveConflict(
  conflictId: string,
  chosenSourceUrl: string,
  decidedById: string,
  reason: string
): Promise<{ ok: boolean; error?: string; chosenStatus?: IntelligenceStatus }> {
  const conflict = await db.higherStudyConflict.findUnique({ where: { id: conflictId } });
  if (!conflict) return { ok: false, error: "conflict not found" };
  if (conflict.status !== "open") return { ok: false, error: "conflict already resolved" };
  let candidates: EvidenceCandidate[] = [];
  try {
    candidates = JSON.parse(conflict.candidates);
  } catch {
    return { ok: false, error: "candidates unreadable" };
  }
  const chosen = candidates.find((c) => c.sourceUrl === chosenSourceUrl);
  if (!chosen) return { ok: false, error: "chosen value is not one of the preserved candidates" };

  const chosenStatus: IntelligenceStatus =
    chosen.sourceLevel === "L1_OFFICIAL" ? "OFFICIAL_SOURCE_VERIFIED" : "HUMAN_REVIEW_REQUIRED";
  const resolution = `Human decision by ${decidedById}: value from ${chosen.sourceUrl} (${chosen.sourceLevel}). Reason: ${reason}. All other candidate values remain preserved in this record.`;

  let decided = false;
  await db.$transaction(async (tx) => {
    // Only an open conflict can be decided, so two reviewers cannot both win.
    const changed = await tx.higherStudyConflict.updateMany({
      where: { id: conflictId, status: "open" },
      data: {
        status: "resolved",
        resolvedValue: chosen.normalisedValue,
        resolvedById: decidedById,
        resolvedAt: new Date(),
        resolution,
      },
    });
    if (changed.count !== 1) return;
    decided = true;

    await tx.higherStudyEvidence.updateMany({
      where: { entityType: conflict.entityType, entityId: conflict.entityId, field: conflict.field, sourceUrl: chosenSourceUrl },
      data: chosenStatus === "OFFICIAL_SOURCE_VERIFIED"
        ? { status: chosenStatus, lastVerifiedAt: new Date(), verifiedById: decidedById }
        : { status: chosenStatus },
    });
    // Non-chosen candidates stay CONFLICTING_INFORMATION on record.
    await tx.higherStudyReviewTask.updateMany({
      where: { refType: "conflict", refId: conflictId, status: { in: OPEN_TASK_STATUSES } },
      data: { status: "resolved", decidedById, decidedAt: new Date(), resolution: reason },
    });
  });

  if (!decided) return { ok: false, error: "conflict already resolved" };
  return { ok: true, chosenStatus };
}
