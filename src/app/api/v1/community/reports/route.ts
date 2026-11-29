import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, loadGroupAccess, notifyUsers, recordCommunityAction, usersAreBlocked } from "@/lib/community/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const input = await readBoundedJsonOrThrow(req, 16 * 1024).catch(() => null) as { targetType?: unknown; targetId?: unknown; groupId?: unknown; reason?: unknown; details?: unknown } | null;
  const type = typeof input?.targetType === "string" ? input.targetType : "";
  const targetId = typeof input?.targetId === "string" ? input.targetId : "";
  const reason = typeof input?.reason === "string" ? input.reason : "";
  const details = typeof input?.details === "string" ? input.details.trim().slice(0, 1000) : "";
  if (!targetId || !["post", "comment", "group", "user"].includes(type) || !["spam", "harassment", "harmful", "privacy", "other"].includes(reason)) return apiError("A valid report target and reason are required.", 400, "invalid_report");
  const rate = await checkContentRateLimit("community.report", auth.user.userId, 10, 24 * 60 * 60_000);
  if (!rate.allowed) return apiError("Report rate limit reached.", 429, "rate_limited");
  let groupId = typeof input?.groupId === "string" ? input.groupId : null;
  let postId: string | null = null;
  let commentId: string | null = null;
  let targetUserId: string | null = null;
  if (type === "post") {
    const post = await db.communityPost.findUnique({ where: { id: targetId } });
    if (!post || post.status === "deleted") return apiError("Post not found.", 404, "not_found");
    groupId = post.groupId; postId = post.id;
    const access = await loadGroupAccess(post.groupId, auth.user);
    if (!access.canRead || await usersAreBlocked(auth.user.userId, post.authorId)) return apiError("Post not found.", 404, "not_found");
  } else if (type === "comment") {
    const comment = await db.communityComment.findUnique({ where: { id: targetId } });
    if (!comment || comment.status === "deleted") return apiError("Comment not found.", 404, "not_found");
    const post = await db.communityPost.findUnique({ where: { id: comment.postId } });
    if (!post) return apiError("Post not found.", 404, "not_found");
    groupId = post.groupId; postId = post.id; commentId = comment.id;
    const access = await loadGroupAccess(post.groupId, auth.user);
    if (!access.canRead || await usersAreBlocked(auth.user.userId, comment.authorId)) return apiError("Comment not found.", 404, "not_found");
  } else if (type === "group") {
    const access = await loadGroupAccess(targetId, auth.user);
    if (!access.canRead) return apiError("Group not found.", 404, "not_found");
    groupId = targetId;
  } else {
    targetUserId = targetId;
    if (targetUserId === auth.user.userId) return apiError("You cannot report yourself.", 400, "self_report");
    const activeUser = await db.user.findFirst({ where: { id: targetUserId, status: "active" }, select: { id: true } });
    if (!activeUser) return apiError("Member not found.", 404, "not_found");
    if (groupId) {
      const access = await loadGroupAccess(groupId, auth.user);
      if (!access.canRead) return apiError("Group not found.", 404, "not_found");
      const membership = await db.communityMembership.findUnique({ where: { groupId_userId: { groupId, userId: targetUserId } } });
      if (!membership || membership.status !== "active") return apiError("Member not found in this group.", 404, "not_found");
    }
  }
  if (type !== "user" && !groupId) return apiError("Report context is unavailable.", 404, "not_found");
  const report = await db.communityReport.create({ data: {
    groupId, postId, commentId, targetUserId, reporterId: auth.user.userId, reason, details: details || null,
  } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: "report.created", targetType: "CommunityReport", targetId: report.id, details: { reportType: type, reason } });
  if (groupId) {
    const mods = await db.communityMembership.findMany({ where: { groupId, status: "active", role: { in: ["owner", "moderator"] } }, select: { userId: true }, take: 50 });
    await notifyUsers(mods.map((member) => member.userId), "New community report", `A member submitted a ${reason} report for review.`, `/community/groups/${groupId}/moderation`);
  }
  return apiOk({ id: report.id, status: report.status }, "Report submitted for moderation.", 201);
}
