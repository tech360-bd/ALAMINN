import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  apiError, apiOk, blockedUserIds, checkContentRateLimit, getCommunityPolicy,
  hasBlockedWords, loadGroupAccess, notifyUsers, recordCommunityAction,
  safeDisplayNames, usersAreBlocked,
} from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ postId: string }> };
function stringIds(value: unknown) {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") { try { return stringIds(JSON.parse(value)); } catch { return []; } }
  return [];
}

export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId } });
  if (!post || post.status === "deleted") return apiError("Post not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead || (post.status !== "published" && !access.canModerate)) return apiError("Post not found.", 404, "not_found");
  const blocked = await blockedUserIds(auth.user.userId);
  const status = access.canModerate ? { in: ["published", "pending", "hidden"] } : "published";
  const page = Math.max(1, Number(new URL(req.url).searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(new URL(req.url).searchParams.get("pageSize") || 20) || 20));
  const where = { postId, parentId: null, status, ...(blocked.length ? { authorId: { notIn: blocked } } : {}) };
  const [comments, total] = await Promise.all([
    db.communityComment.findMany({
      where, orderBy: { createdAt: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
      include: { replies: { where: { status, ...(blocked.length ? { authorId: { notIn: blocked } } : {}) }, orderBy: { createdAt: "asc" }, take: 100 } },
    }),
    db.communityComment.count({ where }),
  ]);
  const ids = comments.flatMap((comment) => [comment.authorId, ...comment.replies.map((reply) => reply.authorId)]);
  const names = await safeDisplayNames(ids, auth.user.userId);
  return apiOk({ comments: comments.map((comment) => ({
    id: comment.id, postId: comment.postId, parentId: comment.parentId, authorId: comment.authorId,
    authorName: names.get(comment.authorId) || "Community member", body: comment.body, status: comment.status,
    mentions: parseMentions(comment.mentions), createdAt: comment.createdAt,
    replies: comment.replies.map((reply) => ({ id: reply.id, postId: reply.postId, parentId: reply.parentId, authorId: reply.authorId, authorName: names.get(reply.authorId) || "Community member", body: reply.body, status: reply.status, createdAt: reply.createdAt })),
  })) }, "Comments loaded.", 200, { page, pageSize, total, totalPages: Math.ceil(total / pageSize), canModerate: access.canModerate });
}

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId }, include: { group: true } });
  if (!post || post.status !== "published") return apiError("Post not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return apiError("Post not found.", 404, "not_found");
  if (!access.activeMember) return apiError("Join the group before commenting.", 403, "membership_required");
  if (post.lockedAt || post.group.status !== "active") return apiError("Comments are locked for this post.", 409, "post_locked");
  if (await usersAreBlocked(auth.user.userId, post.authorId)) return apiError("This interaction is unavailable due to a privacy block.", 403, "blocked");
  const rate = await checkContentRateLimit("community.comment.create", auth.user.userId, 40, 60 * 60_000);
  if (!rate.allowed) return apiError("Comment rate limit reached.", 429, "rate_limited");
  const body = await readBoundedJsonOrThrow(req, 128 * 1024).catch(() => null) as { body?: unknown; parentId?: unknown; mentions?: unknown } | null;
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  const policy = await getCommunityPolicy();
  if (!text || text.length > policy.maxCommentLength) return apiError(`Comment text must be 1–${policy.maxCommentLength} characters.`, 400, "invalid_comment");
  let parentId: string | null = typeof body?.parentId === "string" ? body.parentId : null;
  let parentAuthorId: string | null = null;
  if (parentId) {
    const parent = await db.communityComment.findUnique({ where: { id: parentId }, select: { id: true, postId: true, parentId: true, authorId: true, status: true } });
    if (!parent || parent.postId !== postId || parent.status !== "published") return apiError("Reply target not found.", 404, "reply_target_not_found");
    if (await usersAreBlocked(auth.user.userId, parent.authorId)) return apiError("This interaction is unavailable due to a privacy block.", 403, "blocked");
    parentId = parent.parentId || parent.id;
    const root = parent.parentId ? await db.communityComment.findUnique({ where: { id: parentId }, select: { authorId: true, status: true } }) : parent;
    if (!root || root.status !== "published") return apiError("Reply target not found.", 404, "reply_target_not_found");
    if (await usersAreBlocked(auth.user.userId, root.authorId)) return apiError("This interaction is unavailable due to a privacy block.", 403, "blocked");
    parentAuthorId = root.authorId;
  }
  const rawMentions = [...new Set(stringIds(body?.mentions))].filter((id) => id !== auth.user!.userId).slice(0, 20);
  let mentions: string[] = [];
  if (rawMentions.length) {
    const [activeUsers, memberRows, optedOut, blocked] = await Promise.all([
      db.user.findMany({ where: { id: { in: rawMentions }, status: "active" }, select: { id: true } }),
      db.communityMembership.findMany({ where: { groupId: post.groupId, userId: { in: rawMentions }, status: "active" }, select: { userId: true } }),
      db.communityUserSetting.findMany({ where: { userId: { in: rawMentions }, allowMentions: false }, select: { userId: true } }),
      blockedUserIds(auth.user.userId),
    ]);
    const active = new Set(activeUsers.map((user) => user.id));
    const members = new Set(memberRows.map((member) => member.userId));
    const noMentions = new Set(optedOut.map((setting) => setting.userId));
    const blockedSet = new Set(blocked);
    if (rawMentions.some((id) => blockedSet.has(id)) || (await Promise.all(rawMentions.map((id) => usersAreBlocked(auth.user!.userId, id)))).some(Boolean)) return apiError("A selected member cannot be mentioned due to privacy settings.", 403, "mention_blocked");
    mentions = rawMentions.filter((id) => active.has(id) && members.has(id) && !noMentions.has(id));
  }
  const status = post.group.postsModerated || hasBlockedWords(text, policy.blockedWords) ? "pending" : "published";
  const comment = await db.communityComment.create({ data: {
    postId, authorId: auth.user.userId, parentId, body: text, mentions: JSON.stringify(mentions), status,
  } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId: post.groupId, action: status === "pending" ? "comment.submitted_for_review" : "comment.created", targetType: "CommunityComment", targetId: comment.id });
  const recipients = [parentAuthorId || post.authorId, ...mentions]
    .filter((id): id is string => !!id && id !== auth.user!.userId);
  if (status === "published") await notifyUsers(recipients, parentId ? "New reply in your group thread" : "New group comment", `${auth.user.name} ${parentId ? "replied to your comment" : "commented on your post"}.`, `/community/groups/${post.groupId}`);
  return apiOk({ comment: { ...comment, authorName: auth.user.name } }, status === "pending" ? "Comment submitted for moderation." : "Comment posted.", 201);
}

function parseMentions(raw: string | null) {
  try { const value = JSON.parse(raw || "[]") as unknown; return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []; } catch { return []; }
}
