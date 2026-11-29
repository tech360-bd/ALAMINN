import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, getCommunityPolicy, loadGroupAccess, notifyUsers, recordCommunityAction } from "@/lib/community/server";

type Context = { params: Promise<{ postId: string }> };
export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId }, include: { group: true } });
  if (!post) return apiError("Post not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return apiError("Post not found.", 404, "not_found");
  const body = await readBoundedJsonOrThrow(req, 256 * 1024).catch(() => null) as { action?: unknown; body?: unknown } | null;
  if (!body || typeof body.action !== "string") return apiError("A post action is required.", 400, "invalid_action");
  if (body.action === "edit") {
    if (post.authorId !== auth.user.userId || post.status === "deleted") return apiError("Only the post author can edit this post.", 403, "forbidden");
    if (!access.activeMember) return apiError("Active group membership is required to edit a post.", 403, "membership_required");
    if (post.lockedAt || post.group.status !== "active") return apiError("This post is locked.", 409, "post_locked");
    if (typeof body.body !== "string") return apiError("Post text is required.", 400, "body_required");
    const text = body.body.trim();
    const policy = await getCommunityPolicy();
    if (text.length > policy.maxPostLength) return apiError("Post is too long.", 413, "post_too_long");
    const updated = await db.communityPost.update({ where: { id: postId }, data: { body: text, status: post.group.postsModerated ? "pending" : post.status } });
    await recordCommunityAction({ actorId: auth.user.userId, groupId: post.groupId, action: "post.edited", targetType: "CommunityPost", targetId: postId });
    return apiOk({ post: updated }, updated.status === "pending" ? "Edited post sent for review." : "Post updated.");
  }
  const allowedActions = new Set(["pin", "unpin", "lock", "unlock", "approve", "hide", "restore", "delete"]);
  if (!allowedActions.has(body.action)) return apiError("Unsupported post action.", 400, "invalid_action");
  const canManageOwn = body.action === "delete" && post.authorId === auth.user.userId;
  if (!access.canModerate && !canManageOwn) return apiError("Group moderator permission required.", 403, "forbidden");
  if (body.action === "approve" && post.status !== "pending") return apiError("Only pending posts can be approved.", 409, "not_pending");
  if (["restore", "hide", "delete"].includes(body.action) && post.status === "deleted" && body.action !== "restore") return apiError("Post is already deleted.", 409, "already_deleted");
  const data: Record<string, unknown> = {};
  if (body.action === "pin") data.pinnedAt = new Date();
  if (body.action === "unpin") data.pinnedAt = null;
  if (body.action === "lock") data.lockedAt = new Date();
  if (body.action === "unlock") data.lockedAt = null;
  if (body.action === "approve" || body.action === "restore") data.status = "published";
  if (body.action === "hide") data.status = "hidden";
  if (body.action === "delete") data.status = "deleted";
  const updated = await db.communityPost.update({ where: { id: postId }, data });
  await recordCommunityAction({ actorId: auth.user.userId, groupId: post.groupId, action: `post.${body.action}`, targetType: "CommunityPost", targetId: postId, details: { previousStatus: post.status, status: updated.status } });
  if (["approve", "restore"].includes(body.action)) await notifyUsers([post.authorId], "Your group post is visible", `A moderator approved your post in ${post.group.name}.`, `/community/groups/${post.groupId}`);
  return apiOk({ post: updated }, `Post ${body.action}d.`);
}
