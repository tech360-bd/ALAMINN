import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, loadGroupAccess, notifyUsers, usersAreBlocked } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ postId: string }> };
const EMOJI = new Set(["👍", "❤️", "😂", "😮", "🙏", "🎉"]);

async function target(req: NextRequest, postId: string) {
  const auth = await requireAuth(req);
  if (!auth.user) return { error: auth.error };
  const post = await db.communityPost.findUnique({ where: { id: postId }, include: { group: true } });
  if (!post || post.status !== "published") return { error: apiError("Post not found.", 404, "not_found") };
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return { error: apiError("Post not found.", 404, "not_found") };
  if (!access.activeMember) return { error: apiError("Join the group before reacting.", 403, "membership_required") };
  return { post, auth, access };
}

export async function POST(req: NextRequest, ctx: Context) {
  const { postId } = await ctx.params;
  const checked = await target(req, postId);
  if (checked.error) return checked.error;
  const { post, auth } = checked;
  if (post.lockedAt || post.group.status !== "active") return apiError("Interactions are locked for this post.", 409, "post_locked");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { emoji?: unknown; commentId?: unknown } | null;
  const emoji = typeof body?.emoji === "string" ? body.emoji : "";
  if (!EMOJI.has(emoji)) return apiError("Unsupported reaction.", 400, "invalid_reaction");
  const rate = await checkContentRateLimit("community.reaction", auth.user.userId, 120, 60 * 60_000);
  if (!rate.allowed) return apiError("Reaction rate limit reached.", 429, "rate_limited");
  const commentId = typeof body?.commentId === "string" ? body.commentId : null;
  let recipientId = post.authorId;
  if (commentId) {
    const comment = await db.communityComment.findUnique({ where: { id: commentId } });
    if (!comment || comment.postId !== postId || comment.status !== "published") return apiError("Comment not found.", 404, "not_found");
    if (await usersAreBlocked(auth.user.userId, comment.authorId)) return apiError("This interaction is unavailable due to a privacy block.", 403, "blocked");
    recipientId = comment.authorId;
    await db.communityReaction.upsert({
      where: { commentId_userId: { commentId, userId: auth.user.userId } },
      create: { commentId, userId: auth.user.userId, emoji },
      update: { emoji },
    });
  } else {
    if (await usersAreBlocked(auth.user.userId, post.authorId)) return apiError("This interaction is unavailable due to a privacy block.", 403, "blocked");
    await db.communityReaction.upsert({
      where: { postId_userId: { postId, userId: auth.user.userId } },
      create: { postId, userId: auth.user.userId, emoji },
      update: { emoji },
    });
  }
  if (recipientId !== auth.user.userId) await notifyUsers([recipientId], "New community reaction", `${auth.user.name} reacted to your ${commentId ? "comment" : "post"}.`, `/community/groups/${post.groupId}`);
  return apiOk({ emoji }, "Reaction saved.");
}

export async function DELETE(req: NextRequest, ctx: Context) {
  const { postId } = await ctx.params;
  const checked = await target(req, postId);
  if (checked.error) return checked.error;
  const { auth } = checked;
  const commentId = new URL(req.url).searchParams.get("commentId");
  if (commentId) {
    const comment = await db.communityComment.findFirst({ where: { id: commentId, postId, status: "published" }, select: { id: true } });
    if (!comment) return apiError("Comment not found.", 404, "not_found");
    await db.communityReaction.deleteMany({ where: { commentId, userId: auth.user.userId } });
  } else await db.communityReaction.deleteMany({ where: { postId, userId: auth.user.userId } });
  return apiOk({ removed: true }, "Reaction removed.");
}
