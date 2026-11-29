import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, getCommunityPolicy, loadGroupAccess, recordCommunityAction, usersAreBlocked } from "@/lib/community/server";

type Context = { params: Promise<{ postId: string }> };
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const source = await db.communityPost.findUnique({ where: { id: postId } });
  if (!source || source.status !== "published") return apiError("Post not found.", 404, "not_found");
  const sourceAccess = await loadGroupAccess(source.groupId, auth.user);
  if (!sourceAccess.canRead || await usersAreBlocked(auth.user.userId, source.authorId)) return apiError("Post not found.", 404, "not_found");
  const body = await readBoundedJsonOrThrow(req, 256 * 1024).catch(() => null) as { targetGroupId?: unknown; body?: unknown } | null;
  const targetGroupId = typeof body?.targetGroupId === "string" ? body.targetGroupId : source.groupId;
  const targetAccess = await loadGroupAccess(targetGroupId, auth.user);
  if (!targetAccess.group || !targetAccess.canRead) return apiError("Target group not found.", 404, "not_found");
  if (!targetAccess.activeMember) return apiError("Join the target group before sharing.", 403, "membership_required");
  if (targetAccess.group.status !== "active") return apiError("The target group is locked.", 409, "group_locked");
  const rate = await checkContentRateLimit("community.post.share", auth.user.userId, 20, 60 * 60_000);
  if (!rate.allowed) return apiError("Share rate limit reached.", 429, "rate_limited");
  const commentary = typeof body?.body === "string" ? body.body.trim() : "";
  const policy = await getCommunityPolicy();
  if (commentary.length > policy.maxPostLength) return apiError("Commentary is too long.", 413, "post_too_long");
  const status = targetAccess.group.postsModerated ? "pending" : "published";
  const shared = await db.communityPost.create({ data: {
    groupId: targetGroupId, authorId: auth.user.userId, body: commentary, sharedPostId: source.id, status,
  } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId: targetGroupId, action: "post.shared", targetType: "CommunityPost", targetId: shared.id, details: { sourcePostId: source.id } });
  return apiOk({ post: shared }, status === "pending" ? "Share submitted for moderation." : "Post shared.", 201);
}
