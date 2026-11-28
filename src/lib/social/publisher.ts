import { db } from "@/lib/db";
import { getAdapter } from "./adapters";
import { getGlobalState } from "./policy-server";
import { decryptToken } from "./crypto";

const STALE_CLAIM_MS = 30 * 60_000;
const INTERRUPTED_ERROR = "Publishing interrupted; provider outcome is unknown. Verify the provider before manually retrying.";

/**
 * Release abandoned claims into an operator-visible failed state. Never retry
 * a stale provider call automatically: it may have reached the provider before
 * the process stopped, and a blind retry could publish a duplicate.
 */
async function recoverStalePublishingClaims(now = new Date()): Promise<number> {
  const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS);
  const staleTargets = await db.socialContentTarget.findMany({
    where: { status: "publishing", updatedAt: { lt: staleBefore } },
    select: { id: true, contentId: true },
  });
  let recoveredTargets = 0;
  if (staleTargets.length) {
    const result = await db.socialContentTarget.updateMany({
      where: { id: { in: staleTargets.map(({ id }) => id) }, status: "publishing", updatedAt: { lt: staleBefore } },
      data: { status: "failed", error: INTERRUPTED_ERROR },
    });
    recoveredTargets = result.count;
  }

  const staleContent = await db.socialContent.findMany({
    where: { status: "publishing", updatedAt: { lt: staleBefore } },
    select: { id: true },
  });
  for (const { id } of staleContent) {
    const staleIds = staleTargets.filter((target) => target.contentId === id).map(({ id: targetId }) => targetId);
    const recentActivity = await db.socialContentTarget.findFirst({
      where: {
        contentId: id,
        updatedAt: { gt: staleBefore },
        ...(staleIds.length ? { id: { notIn: staleIds } } : {}),
      },
      select: { id: true },
    });
    if (recentActivity) continue;

    const targets = await db.socialContentTarget.findMany({ where: { contentId: id }, select: { status: true } });
    if (targets.some(({ status }) => status === "publishing")) continue;
    const anyPublished = targets.some(({ status }) => status === "published");
    const anyUnconfirmed = targets.some(({ status }) => status !== "published");
    await db.socialContent.updateMany({
      where: { id, status: "publishing", updatedAt: { lt: staleBefore } },
      data: { status: anyPublished && !anyUnconfirmed ? "published" : "failed" },
    });
  }
  return recoveredTargets;
}

/** Publish approved, due posts. Never equate a dev/no-token result with delivery.
 * Atomic content/target claims prevent overlapping cron runs from double-sending.
 * Failed targets are left failed for explicit operator review, not blindly retried.
 */
export async function publishDueContent(): Promise<{ published: number; failed: number; suppressed: number }> {
  const recovered = await recoverStalePublishingClaims();
  const state = await getGlobalState();
  if (!state?.publishingEnabled) return { published: 0, failed: recovered, suppressed: 0 };
  const due = await db.socialContent.findMany({ where: { status: "scheduled", scheduledAt: { lte: new Date() }, approvedById: { not: null } }, select: { id: true }, take: 25 });
  let published = 0, failed = recovered, suppressed = 0;
  for (const entry of due) {
    const claim = await db.socialContent.updateMany({ where: { id: entry.id, status: "scheduled", scheduledAt: { lte: new Date() }, approvedById: { not: null } }, data: { status: "publishing" } });
    if (!claim.count) continue;
    const content = await db.socialContent.findUnique({ where: { id: entry.id }, include: { targets: { include: { account: true } } } });
    if (!content) continue;
    if (!content.targets.length) { await db.socialContent.update({ where: { id: content.id }, data: { status: "failed" } }); failed++; continue; }
    let anySent = false, anyFailed = false;
    for (const target of content.targets) {
      if (target.status !== "pending") { if (target.status === "published") anySent = true; else anyFailed = true; continue; }
      const targetClaim = await db.socialContentTarget.updateMany({ where: { id: target.id, status: "pending" }, data: { status: "publishing", attempts: { increment: 1 } } });
      if (!targetClaim.count) continue;
      const current = await getGlobalState(); const a = target.account;
      const capabilities = (() => { try { return JSON.parse(a.capabilities || "[]") as string[]; } catch { return []; } })();
      if (!current?.publishingEnabled || !a.tokenEncrypted || !decryptToken(a.tokenEncrypted) || a.status !== "connected" || !capabilities.includes("publish") || (a.tokenExpiresAt && a.tokenExpiresAt <= new Date())) {
        await db.socialContentTarget.update({ where: { id: target.id }, data: { status: "suppressed", error: "Publishing disabled, account disconnected, token unavailable/expired, or capability missing." } }); suppressed++; anyFailed = true; continue;
      }
      try {
        let variants: Record<string, string> = {}; let media: string[] = [];
        try { variants = JSON.parse(content.variants || "{}"); media = JSON.parse(content.mediaUrls || "[]"); } catch { /* default body */ }
        if (!Array.isArray(media)) media = [];
        const result = await getAdapter(a.platform).publish(a, variants[a.platform] || content.body, media);
        const sent = result.actuallySent && result.status === "sent" && !!result.providerId;
        await db.socialContentTarget.update({ where: { id: target.id }, data: { status: sent ? "published" : "failed", providerPostId: sent ? result.providerId : null, error: sent ? null : result.error || "Provider did not confirm publication.", publishedAt: sent ? new Date() : null } });
        if (sent) { published++; anySent = true; } else { failed++; anyFailed = true; }
      } catch {
        // Do not strand a claimed target or blindly retry an ambiguous send.
        await db.socialContentTarget.update({ where: { id: target.id }, data: { status: "failed", error: "Publishing interrupted. Verify the provider before retrying." } }).catch(() => null);
        failed++; anyFailed = true;
      }
    }
    await db.socialContent.update({ where: { id: content.id }, data: { status: anySent && !anyFailed ? "published" : "failed" } });
  }
  return { published, failed, suppressed };
}
