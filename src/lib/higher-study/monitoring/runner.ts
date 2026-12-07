import { db } from "@/lib/db";
import { fetchApprovedSource } from "@/lib/uci/source-fetch";
import { canFetch, INTELLIGENCE_USER_AGENT } from "../intelligence/robots";
import { contentHash, extractSignals, diffSignals } from "./engine";
import { acquireMonitoringCycle, completeMonitoringCycle, failMonitoringCycle } from "./cycle-lock";

/** One monitoring cycle. Lock = the shared two-hour cycle window (survives restarts via DB). Bounded batch. */
export async function runMonitoringCycle(maxSources = 50): Promise<{ runId: string; checked: number; failed: number; changes: number; skipped?: string }> {
  const lock = await acquireMonitoringCycle();
  if (!lock.ok) return { runId: lock.runId, checked: 0, failed: 0, changes: 0, skipped: lock.reason };
  const run = { id: lock.runId };
  try {
    // Auto-register official source URLs already stored on catalogue records (no invented URLs).
    await syncSourcesFromCatalogue();
    const sources = await db.higherStudySourceRecord.findMany({ where: { active: true }, orderBy: { lastCheckedAt: "asc" }, take: maxSources });
    let checked = 0, failed = 0, changes = 0;
    for (const src of sources) {
      try {
        const permission = await canFetch(src.url);
        if (!permission.allowed) {
          await db.higherStudySourceRecord.update({
            where: { id: src.id },
            data: { lastCheckedAt: new Date(), lastStatus: "permission-skipped" },
          });
          continue;
        }
        if (permission.crawlDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(permission.crawlDelayMs, 10_000)));
        }
        const target = new URL(src.url);
        const res = await fetchApprovedSource(target, target, {
          userAgent: INTELLIGENCE_USER_AGENT,
          maxBytes: 500_000,
          timeout: 15_000,
        });
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
        const html = res.body.toString("utf8").slice(0, 500_000);
        const hash = contentHash(html); const signals = extractSignals(html);
        const last = await db.higherStudySourceSnapshot.findFirst({ where: { sourceId: src.id }, orderBy: { fetchedAt: "desc" } });
        await db.higherStudySourceSnapshot.create({ data: { sourceId: src.id, contentHash: hash, title: signals.title, signals: JSON.stringify(signals), httpStatus: res.status } });
        let prevSignals = null; try { prevSignals = last?.signals ? JSON.parse(last.signals) : null; } catch { prevSignals = null; }
        if (!last || last.contentHash !== hash) {
          for (const d of diffSignals(prevSignals, signals, src.sourceType)) {
            // Suppress exact duplicate pending change for same entity+field.
            const dup = await db.higherStudyDataChange.findFirst({ where: { sourceId: src.id, field: d.field, status: "pending", newValue: d.newValue } });
            if (dup) continue;
            await db.higherStudyDataChange.create({ data: { runId: run.id, sourceId: src.id, entityType: src.entityType || "course", entityId: src.entityId, entityLabel: src.title, field: d.field, changeType: d.changeType, impact: d.impact, oldValue: d.oldValue, newValue: d.newValue, sourceUrl: src.url, confidence: d.confidence, aiSummary: d.aiSummary } });
            changes++;
          }
        }
        await db.higherStudySourceRecord.update({ where: { id: src.id }, data: { lastCheckedAt: new Date(), lastStatus: last && last.contentHash !== hash ? "changed" : "ok", failCount: 0 } });
        checked++;
      } catch (e) {
        failed++;
        await db.higherStudySourceRecord.update({ where: { id: src.id }, data: { lastCheckedAt: new Date(), lastStatus: "unavailable", failCount: { increment: 1 } } }).catch(() => null);
        // One open review item per failing source: a source that keeps failing
        // refreshes its item instead of adding a new one every week.
        const summary = `Fetch failed: ${e instanceof Error ? e.message : "unknown"}. Existing verified data was NOT modified.`;
        const openItem = await db.higherStudyDataChange.findFirst({
          where: { sourceId: src.id, changeType: "SOURCE_UNAVAILABLE", status: "needs-review" },
          select: { id: true },
        });
        if (openItem) {
          await db.higherStudyDataChange.update({ where: { id: openItem.id }, data: { aiSummary: summary } }).catch(() => null);
        } else {
          await db.higherStudyDataChange.create({ data: { runId: run.id, sourceId: src.id, entityType: src.entityType || "course", entityId: src.entityId, entityLabel: src.title, changeType: "SOURCE_UNAVAILABLE", impact: "MEDIUM", sourceUrl: src.url, confidence: 1, aiSummary: summary, status: "needs-review" } }).catch(() => null);
        }
      }
    }
    await completeMonitoringCycle(run.id, { sourcesChecked: checked, sourcesFailed: failed, changesDetected: changes });
    return { runId: run.id, checked, failed, changes };
  } catch (error) {
    // Never leave a run looking like it is still in progress after a failure.
    await failMonitoringCycle(run.id, error);
    throw error;
  }
}
async function syncSourcesFromCatalogue() {
  const [courses, unis, schols] = await Promise.all([
    db.higherStudyCourse.findMany({ where: { officialSourceUrl: { not: null } }, select: { id: true, title: true, officialSourceUrl: true }, take: 500 }),
    db.higherStudyUniversity.findMany({ where: { officialSourceUrl: { not: null } }, select: { id: true, officialName: true, officialSourceUrl: true }, take: 500 }),
    db.higherStudyScholarship.findMany({ where: { officialSourceUrl: { not: null } }, select: { id: true, name: true, officialSourceUrl: true }, take: 500 }),
  ]);
  const rows = [
    ...courses.map((c) => ({ url: c.officialSourceUrl!, entityType: "course", entityId: c.id, title: c.title, sourceType: "university-course" })),
    ...unis.map((u) => ({ url: u.officialSourceUrl!, entityType: "university", entityId: u.id, title: u.officialName, sourceType: "uni-admissions" })),
    ...schols.map((s) => ({ url: s.officialSourceUrl!, entityType: "scholarship", entityId: s.id, title: s.name, sourceType: "uni-scholarship" })),
  ];
  for (const r of rows) await db.higherStudySourceRecord.upsert({ where: { url: r.url }, create: r, update: {} }).catch(() => null);
}
