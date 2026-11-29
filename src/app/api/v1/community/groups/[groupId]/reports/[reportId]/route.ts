import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess, notifyUsers, recordCommunityAction } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string; reportId: string }> };
export async function PATCH(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId, reportId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const report = await db.communityReport.findFirst({ where: { id: reportId, groupId } });
  if (!report) return apiError("Report not found.", 404, "not_found");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { status?: unknown; action?: unknown } | null;
  const status = typeof body?.status === "string" ? body.status : "reviewed";
  const action = typeof body?.action === "string" ? body.action : "none";
  if (!["reviewed", "dismissed", "actioned"].includes(status) || !["none", "hide_target", "ban_member", "lock_group"].includes(action)) return apiError("Invalid moderation action.", 400, "invalid_action");
  if (action === "hide_target" && !report.postId && !report.commentId) return apiError("This report has no hideable content.", 409, "unsupported_action");
  if (action === "ban_member" && !report.targetUserId) return apiError("This report does not target a member.", 409, "unsupported_action");
  if (action === "lock_group" && !access.group) return apiError("Group is unavailable.", 404, "not_found");
  if (action === "ban_member") {
    const member = await db.communityMembership.findUnique({ where: { groupId_userId: { groupId, userId: report.targetUserId! } } });
    if (!member || member.role === "owner") return apiError("Group owner cannot be banned by this action.", 409, "owner_protected");
  }
  await db.$transaction(async (tx) => {
    await tx.communityReport.update({ where: { id: reportId }, data: { status, reviewedById: auth.user!.userId, updatedAt: new Date() } });
    if (action === "hide_target" && report.commentId) await tx.communityComment.update({ where: { id: report.commentId }, data: { status: "hidden" } });
    else if (action === "hide_target" && report.postId) await tx.communityPost.update({ where: { id: report.postId }, data: { status: "hidden" } });
    if (action === "ban_member" && report.targetUserId) await tx.communityMembership.update({ where: { groupId_userId: { groupId, userId: report.targetUserId } }, data: { status: "banned", role: "member", updatedAt: new Date() } });
    if (action === "lock_group") await tx.communityGroup.update({ where: { id: groupId }, data: { status: "locked" } });
  });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: `report.${action === "none" ? status : action}`, targetType: "CommunityReport", targetId: reportId, details: { status, action } });
  await notifyUsers([report.reporterId], "Your community report was reviewed", `A group moderator marked your report as ${status}.`, `/community/groups/${groupId}`);
  if (report.targetUserId && action === "ban_member") await notifyUsers([report.targetUserId], "Group membership updated", `Your membership in ${access.group.name} was changed by a moderator.`, `/community`);
  return apiOk({ id: reportId, status, action }, "Group report decision saved.");
}
