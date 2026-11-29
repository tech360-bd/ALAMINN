import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess, notifyUsers, recordCommunityAction } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ commentId: string }> };
export async function PATCH(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { commentId } = await ctx.params;
  const comment = await db.communityComment.findUnique({ where: { id: commentId }, include: { post: { include: { group: true } } } });
  if (!comment) return apiError("Community comment not found.", 404, "not_found");
  const access = await loadGroupAccess(comment.post.groupId, auth.user);
  if (!access.group || !access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { action?: unknown } | null;
  const action = typeof body?.action === "string" ? body.action : "";
  if (!["approve", "hide", "restore", "delete"].includes(action)) return apiError("Unsupported comment moderation action.", 400, "invalid_action");
  if (action === "approve" && comment.status !== "pending") return apiError("Only pending comments can be approved.", 409, "not_pending");
  if (action === "restore" && comment.status !== "hidden" && comment.status !== "deleted") return apiError("Only hidden or deleted comments can be restored.", 409, "invalid_transition");
  if (action === "hide" && comment.status === "deleted") return apiError("Deleted comments cannot be hidden.", 409, "already_deleted");
  const status = action === "approve" || action === "restore" ? "published" : action === "hide" ? "hidden" : "deleted";
  const updated = await db.communityComment.update({ where: { id: commentId }, data: { status } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId: comment.post.groupId, action: `comment.${action}`, targetType: "CommunityComment", targetId: commentId, details: { previousStatus: comment.status, status } });
  if (["approve", "restore"].includes(action)) {
    const parent = comment.parentId ? await db.communityComment.findUnique({ where: { id: comment.parentId }, select: { authorId: true } }) : null;
    const recipients = [comment.authorId, parent?.authorId].filter((id): id is string => !!id && id !== auth.user!.userId);
    await notifyUsers(recipients, "Your group comment is visible", `A moderator approved a comment in ${comment.post.group.name}.`, `/community/groups/${comment.post.groupId}`);
  }
  return apiOk({ id: updated.id, status: updated.status }, `Comment ${action}d.`);
}
