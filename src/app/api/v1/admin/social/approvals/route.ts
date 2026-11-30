import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { ok } from "@/lib/admin-api-server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/v1/admin/social/approvals
 * Batched lookup of `SocialReplyDecision` and `SocialConversation` (3 bounded
 * queries total instead of N+1 per-row `findUnique` round-trips).
 */
export async function GET(req: NextRequest) {
  const g = await requirePermission(req, "social.view");
  if (g.denied) return g.response;

  const u = new URL(req.url);
  const status = u.searchParams.get("status") || "pending";
  const rows = await db.socialApproval.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  if (rows.length === 0) return ok([]);

  const decisionIds = Array.from(new Set(rows.map((r) => r.decisionId).filter(Boolean)));
  const decisions = decisionIds.length
    ? await db.socialReplyDecision.findMany({
        where: { id: { in: decisionIds } },
      })
    : [];
  const decisionMap = new Map(decisions.map((d) => [d.id, d]));

  const conversationIds = Array.from(
    new Set(decisions.map((d) => d.conversationId).filter(Boolean)),
  );
  const conversations = conversationIds.length
    ? await db.socialConversation.findMany({
        where: { id: { in: conversationIds } },
        include: { account: { select: { displayName: true, platform: true } } },
      })
    : [];
  const conversationMap = new Map(conversations.map((c) => [c.id, c]));

  const out = rows.map((a) => {
    const decision = decisionMap.get(a.decisionId) ?? null;
    const conversation = decision ? conversationMap.get(decision.conversationId) ?? null : null;
    return { ...a, decision, conversation };
  });

  return ok(out);
}
