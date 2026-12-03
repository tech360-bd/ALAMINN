import { readBoundedFormData, readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { removeCommunityFile, storeCommunityFile } from "@/lib/community/attachments";
import { AttachmentValidationError, MAX_INBOX_ATTACHMENT_BYTES } from "@/lib/inbox/attachment-storage";
import { serverErrorId } from "@/lib/http/safe-error";
import {
  apiError, apiOk, blockedUserIds, checkContentRateLimit, getCommunityPolicy,
  hasBlockedWords, loadGroupAccess, notifyUsers, recordCommunityAction,
  safeDisplayNames, usersAreBlocked,
} from "@/lib/community/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ groupId: string }> };

function parseArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((x): x is string => typeof x === "string");
  if (typeof value === "string") { try { const parsed = JSON.parse(value) as unknown; return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []; } catch { return []; } }
  return [];
}

export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canRead) return apiError("Group not found.", 404, "not_found");
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(30, Math.max(1, Number(url.searchParams.get("pageSize") || 15) || 15));
  const hiddenAuthors = await blockedUserIds(auth.user.userId);
  const status = access.canModerate ? { in: ["published", "pending", "hidden"] } : "published";
  const where = { groupId, status, ...(hiddenAuthors.length ? { authorId: { notIn: hiddenAuthors } } : {}) };
  const [rows, total] = await Promise.all([
    db.communityPost.findMany({
      where,
      orderBy: [{ pinnedAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        attachments: { orderBy: { createdAt: "asc" }, select: { id: true, filename: true, mimeType: true, size: true } },
        poll: { include: { options: { orderBy: { position: "asc" }, include: { _count: { select: { votes: true } }, votes: { where: { userId: auth.user.userId }, select: { id: true } } } } } },
      },
    }),
    db.communityPost.count({ where }),
  ]);
  const postIds = rows.map((post) => post.id);
  const authorIds = rows.map((post) => post.authorId);
  const [names, reactions, mine, bookmarks, commentCounts, sharedRows] = await Promise.all([
    safeDisplayNames(authorIds, auth.user.userId),
    postIds.length ? db.communityReaction.groupBy({ by: ["postId", "emoji"], where: { postId: { in: postIds } }, _count: { _all: true } }) : Promise.resolve([]),
    postIds.length ? db.communityReaction.findMany({ where: { postId: { in: postIds }, userId: auth.user.userId }, select: { postId: true, emoji: true } }) : Promise.resolve([]),
    postIds.length ? db.communityBookmark.findMany({ where: { postId: { in: postIds }, userId: auth.user.userId }, select: { postId: true } }) : Promise.resolve([]),
    postIds.length ? db.communityComment.groupBy({ by: ["postId"], where: { postId: { in: postIds }, status: "published" }, _count: { _all: true } }) : Promise.resolve([]),
    db.communityPost.findMany({ where: { id: { in: rows.map((post) => post.sharedPostId).filter((id): id is string => !!id) } }, select: { id: true, groupId: true, body: true, authorId: true, status: true } }),
  ]);
  const reactionMap = new Map<string, { emoji: string; count: number }[]>();
  for (const row of reactions) {
    if (!row.postId) continue;
    reactionMap.set(row.postId, [...(reactionMap.get(row.postId) || []), { emoji: row.emoji, count: row._count._all }]);
  }
  const mineMap = new Map(mine.filter((r) => r.postId).map((r) => [r.postId!, r.emoji] as const));
  const saved = new Set(bookmarks.map((r) => r.postId));
  const commentMap = new Map(commentCounts.map((r) => [r.postId, r._count._all] as const));
  const sharedMap = new Map(sharedRows.map((post) => [post.id, post]));
  return apiOk({ posts: rows.map((post) => {
    const shared = post.sharedPostId ? sharedMap.get(post.sharedPostId) : null;
    return {
      id: post.id, groupId: post.groupId, authorId: post.authorId,
      authorName: names.get(post.authorId) || "Community member", body: post.body,
      status: post.status, pinnedAt: post.pinnedAt, locked: !!post.lockedAt,
      sharedPost: shared && shared.groupId === groupId && shared.status === "published" ? { id: shared.id, body: shared.body, authorId: shared.authorId } : null,
      createdAt: post.createdAt, updatedAt: post.updatedAt,
      attachments: post.attachments.map((a) => ({ ...a, url: `/api/v1/community/attachments/${a.id}` })),
      poll: post.poll ? { id: post.poll.id, question: post.poll.question, endsAt: post.poll.endsAt,
        options: post.poll.options.map((option) => ({ id: option.id, text: option.text, count: option._count.votes, voted: option.votes.length > 0 })) } : null,
      reactions: reactionMap.get(post.id) || [], myReaction: mineMap.get(post.id) || null,
      bookmarked: saved.has(post.id), commentCount: commentMap.get(post.id) || 0,
    };
  }) }, "Community posts loaded.", 200, { page, pageSize, total, totalPages: Math.ceil(total / pageSize), canModerate: access.canModerate });
}

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canRead) return apiError("Group not found.", 404, "not_found");
  if (!access.activeMember) return apiError("Join the group before publishing.", 403, "membership_required");
  if (access.group.status !== "active") return apiError("This group is locked or archived.", 409, "group_locked");
  const rate = await checkContentRateLimit("community.post.create", auth.user.userId, 12, 60 * 60_000);
  if (!rate.allowed) return apiError("Post rate limit reached.", 429, "rate_limited");

  let text = ""; let pollQuestion = ""; let pollOptions: string[] = []; let mentionIds: string[] = []; let files: File[] = [];
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const parsedForm = await readBoundedFormData(req, 5 * MAX_INBOX_ATTACHMENT_BYTES + 64 * 1024);
    if (!parsedForm.ok) return apiError("Invalid or oversized multipart form.", parsedForm.status, parsedForm.code);
    const form = parsedForm.value;
    text = String(form.get("body") || "");
    pollQuestion = String(form.get("pollQuestion") || "");
    pollOptions = parseArray(form.get("pollOptions"));
    mentionIds = parseArray(form.get("mentions"));
    files = form.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
  } else {
    const body = await readBoundedJsonOrThrow(req, 256 * 1024).catch(() => null) as Record<string, unknown> | null;
    if (!body) return apiError("Invalid JSON.", 400, "invalid_json");
    text = typeof body.body === "string" ? body.body : "";
    pollQuestion = typeof body.pollQuestion === "string" ? body.pollQuestion : "";
    pollOptions = parseArray(body.pollOptions);
    mentionIds = parseArray(body.mentions);
  }
  const policy = await getCommunityPolicy();
  text = text.trim();
  if (text.length > policy.maxPostLength) return apiError(`Post text must be ${policy.maxPostLength} characters or fewer.`, 413, "post_too_long");
  if (files.length > 5) return apiError("A post can include at most five attachments.", 413, "too_many_attachments");
  pollQuestion = pollQuestion.trim().slice(0, 200);
  pollOptions = [...new Set(pollOptions.map((option) => option.trim()).filter(Boolean))].slice(0, 6);
  if (pollQuestion && (pollOptions.length < 2 || pollOptions.some((option) => option.length > 120))) return apiError("Polls need two to six options, each up to 120 characters.", 400, "invalid_poll");
  if (!text && !files.length && !pollQuestion) return apiError("Add text, an attachment, or a poll.", 400, "empty_post");
  const pending = access.group.postsModerated || hasBlockedWords([text, pollQuestion, ...pollOptions].join(" "), policy.blockedWords);
  const status = pending ? "pending" : "published";

  const uniqueMentions = [...new Set(mentionIds)].filter((id) => id !== auth.user!.userId).slice(0, 20);
  if (uniqueMentions.length) {
    const [users, memberships] = await Promise.all([
      db.user.findMany({ where: { id: { in: uniqueMentions }, status: "active" }, select: { id: true } }),
      db.communityMembership.findMany({ where: { groupId, userId: { in: uniqueMentions }, status: "active" }, select: { userId: true } }),
    ]);
    const preferences = await db.communityUserSetting.findMany({ where: { userId: { in: uniqueMentions }, allowMentions: false }, select: { userId: true } });
    const allowed = new Set(memberships.map((m) => m.userId));
    const active = new Set(users.map((u) => u.id));
    const optedOut = new Set(preferences.map((s) => s.userId));
    const blockChecks = await Promise.all(uniqueMentions.map(async (id) => [id, await usersAreBlocked(auth.user!.userId, id)] as const));
    const blocked = new Set(blockChecks.filter(([, isBlocked]) => isBlocked).map(([id]) => id));
    if (uniqueMentions.some((id) => blocked.has(id))) return apiError("A selected member cannot be mentioned due to privacy settings.", 403, "mention_blocked");
    mentionIds = uniqueMentions.filter((id) => allowed.has(id) && active.has(id) && !optedOut.has(id));
  } else mentionIds = [];

  const stored: Awaited<ReturnType<typeof storeCommunityFile>>[] = [];
  try {
    for (const file of files) stored.push(await storeCommunityFile(file));
  } catch (error) {
    await Promise.all(stored.map((file) => removeCommunityFile(file.storageKey)));
    // Only the attachment validator's own rejections are safe to echo; any
    // other failure (storage, runtime) is reported as a correlation id.
    if (error instanceof AttachmentValidationError) return apiError(error.message, error.status, error.code);
    return apiError("Attachment could not be stored.", 500, "attachment_failed", serverErrorId(error, "v1/community/groups/posts"));
  }

  try {
    const post = await db.communityPost.create({
      data: {
        groupId, authorId: auth.user.userId, body: text, mentions: JSON.stringify(mentionIds), status,
        attachments: { create: stored.map((file) => ({ ...file, uploaderId: auth.user!.userId })) },
        ...(pollQuestion ? { poll: { create: { question: pollQuestion, options: { create: pollOptions.map((option, position) => ({ text: option, position })) } } } } : {}),
      },
      include: { attachments: { select: { id: true, filename: true, mimeType: true, size: true } }, poll: { include: { options: { orderBy: { position: "asc" } } } } },
    });
    await recordCommunityAction({ actorId: auth.user.userId, groupId, action: status === "pending" ? "post.submitted_for_review" : "post.created", targetType: "CommunityPost", targetId: post.id });
    if (status === "published") await notifyUsers(mentionIds, "You were mentioned in a group post", `${auth.user.name} mentioned you in ${access.group.name}.`, `/community/groups/${groupId}`);
    return apiOk({ post: { ...post, attachments: post.attachments.map((a) => ({ ...a, url: `/api/v1/community/attachments/${a.id}` })) } }, status === "pending" ? "Post submitted for moderation." : "Post published.", 201);
  } catch (error) {
    await Promise.all(stored.map((file) => removeCommunityFile(file.storageKey)));
    console.error("[community/posts] create failed", error);
    return apiError("Unable to publish this post.", 500, "post_create_failed");
  }
}

