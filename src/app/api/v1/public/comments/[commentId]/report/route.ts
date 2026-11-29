import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, recordWebsiteCommentAction } from "@/lib/community/server";

type Context = { params: Promise<{ commentId: string }> };
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { commentId } = await ctx.params;
  const comment = await db.websiteComment.findFirst({ where: { id: commentId, status: "approved" }, select: { id: true, contentType: true, targetSlug: true } });
  if (!comment) return apiError("Comment not found.", 404, "not_found");
  const body = await req.json().catch(() => null) as { reason?: unknown; details?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason : "";
  const details = typeof body?.details === "string" ? body.details.trim().slice(0, 1000) : null;
  if (!["spam", "harassment", "harmful", "privacy", "other"].includes(reason)) return apiError("Choose a valid report reason.", 400, "invalid_reason");
  const rate = await checkContentRateLimit("website.comment.report", auth.user.userId, 10, 24 * 60 * 60_000);
  if (!rate.allowed) return apiError("Report rate limit reached.", 429, "rate_limited");
  try {
    const report = await db.websiteCommentReport.create({ data: { commentId, reporterId: auth.user.userId, reason, details } });
    await recordWebsiteCommentAction({ actorId: auth.user.userId, commentId, action: "report.created", details: { reportId: report.id, reason } });
    return apiOk({ id: report.id, status: report.status }, "Report sent to the website moderation queue.", 201);
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return apiError("You have already reported this comment.", 409, "duplicate_report");
    throw error;
  }
}
