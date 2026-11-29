import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, writeAudit } from "@/lib/admin-api-server";
import { recordCommunityAction, notifyUsers } from "@/lib/community/server";

type Context = { params: Promise<{ reportId: string }> };
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "community.moderate");
  if (guard.denied) return guard.response;
  const { reportId } = await ctx.params;
  const report = await db.communityReport.findUnique({ where: { id: reportId }, include: { group: true, post: true, comment: true } });
  if (!report) return fail("Report not found.", ["not_found"], 404);
  const history = report.groupId ? await db.communityModerationHistory.findMany({ where: { groupId: report.groupId }, orderBy: { createdAt: "desc" }, take: 100 }) : [];
  return ok({ report, history }, "Community report detail loaded.");
}

export async function PATCH(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "community.moderate");
  if (guard.denied) return guard.response;
  const { reportId } = await ctx.params;
  const report = await db.communityReport.findUnique({ where: { id: reportId } });
  if (!report) return fail("Report not found.", ["not_found"], 404);
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { status?: unknown; action?: unknown } | null;
  const status = typeof body?.status === "string" ? body.status : "reviewed";
  const action = typeof body?.action === "string" ? body.action : "none";
  if (!["reviewed", "dismissed", "actioned"].includes(status) || !["none", "hide_target", "lock_group"].includes(action)) return fail("Invalid moderation decision.", ["invalid_decision"], 400);
  if (action === "hide_target" && !report.postId && !report.commentId) return fail("This report has no hideable post or comment.", ["unsupported_action"], 409);
  if (action === "lock_group" && !report.groupId) return fail("This report has no group context.", ["unsupported_action"], 409);
  await db.$transaction(async (tx) => {
    await tx.communityReport.update({ where: { id: reportId }, data: { status, reviewedById: guard.session.userId, updatedAt: new Date() } });
    if (action === "hide_target" && report.commentId) await tx.communityComment.update({ where: { id: report.commentId }, data: { status: "hidden" } });
    else if (action === "hide_target" && report.postId) await tx.communityPost.update({ where: { id: report.postId }, data: { status: "hidden" } });
    if (action === "lock_group" && report.groupId) await tx.communityGroup.update({ where: { id: report.groupId }, data: { status: "locked" } });
  });
  await recordCommunityAction({ actorId: guard.session.userId, groupId: report.groupId, action: `report.${action === "none" ? status : action}`, targetType: "CommunityReport", targetId: reportId, details: { status, action } });
  await writeAudit(guard.session, "community.report.moderated", "CommunityReport", reportId, { status, action });
  await notifyUsers([report.reporterId], "Your community report was reviewed", `A moderator marked your report as ${status}.`, "/community");
  return ok({ id: reportId, status, action }, "Report decision saved.");
}
