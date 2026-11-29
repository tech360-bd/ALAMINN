import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, writeAudit } from "@/lib/admin-api-server";
import { notifyUsers, recordWebsiteCommentAction } from "@/lib/community/server";

type Context = { params: Promise<{ reportId: string }> };
export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "website_comments.moderate");
  if (guard.denied) return guard.response;
  const { reportId } = await ctx.params;
  const report = await db.websiteCommentReport.findUnique({ where: { id: reportId }, include: { comment: { select: { contentType: true, targetSlug: true } } } });
  if (!report) return fail("Report not found.", ["not_found"], 404);
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { status?: unknown; action?: unknown } | null;
  const status = typeof body?.status === "string" ? body.status : "reviewed";
  const action = typeof body?.action === "string" ? body.action : "none";
  if (!["reviewed", "dismissed", "actioned"].includes(status) || !["none", "hide", "delete", "restore"].includes(action)) return fail("Invalid report decision.", ["invalid_decision"], 400);

  const outcome = await db.$transaction(async (tx) => {
    let changedCommentId: string | null = null;
    if (action !== "none") {
      const comment = await tx.websiteComment.findUnique({ where: { id: report.commentId } });
      if (!comment) throw new Error("COMMENT_MISSING");
      if (action === "restore" && !["hidden", "deleted"].includes(comment.status)) throw new Error("INVALID_RESTORE");
      if (action === "hide" && comment.status === "deleted") throw new Error("COMMENT_DELETED");
      const next = action === "hide" ? "hidden" : action === "delete" ? "deleted" : "approved";
      await tx.websiteComment.update({ where: { id: comment.id }, data: { status: next, ...(next === "approved" ? { approvedAt: comment.approvedAt ?? new Date() } : {}) } });
      changedCommentId = comment.id;
    }
    const updatedReport = await tx.websiteCommentReport.update({ where: { id: reportId }, data: { status, reviewedById: guard.session.userId, updatedAt: new Date() } });
    return { updatedReport, changedCommentId };
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    if (message === "COMMENT_MISSING") return null;
    if (message === "INVALID_RESTORE" || message === "COMMENT_DELETED") return false;
    throw error;
  });
  if (outcome === null) return fail("Comment no longer exists.", ["not_found"], 404);
  if (outcome === false) return fail("The requested moderation transition is not valid for this comment.", ["invalid_transition"], 409);
  const { updatedReport: updated, changedCommentId } = outcome;
  if (changedCommentId) await recordWebsiteCommentAction({ actorId: guard.session.userId, commentId: changedCommentId, action: `report_action.${action}`, details: { reportId } });
  await writeAudit(guard.session, "website_comment.report_moderated", "WebsiteCommentReport", reportId, { status, action });
  const contentLink = report.comment?.contentType === "article" ? `/articles/${report.comment.targetSlug}` : report.comment ? `/content/${report.comment.targetSlug}` : "/";
  await notifyUsers([report.reporterId], "Your website comment report was reviewed", `A moderator marked your report as ${status}.`, contentLink).catch(() => undefined);
  return ok({ id: updated.id, status: updated.status, action }, "Website comment report decision saved.");
}
