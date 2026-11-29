import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getSessionFromRequest } from "@/lib/auth";
import { clientIp } from "@/lib/auth/ratelimit";
import { db } from "@/lib/db";
import {
  apiError, apiOk, checkContentRateLimit, getWebsiteCommentPolicy,
  hasBlockedWords, notifyUsers, recordWebsiteCommentAction, sameOrigin, safeDisplayNames,
} from "@/lib/community/server";
import { countLinks, findPublishedCommentTarget, normalizeGuestEmail } from "@/lib/website-comments";
import { readBoundedJson } from "@/lib/http/bounded-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const target = await findPublishedCommentTarget(url.searchParams.get("contentType"), url.searchParams.get("slug"));
  if (!target) return apiError("Published content not found.", 404, "not_found");
  const policy = await getWebsiteCommentPolicy();
  if (!policy.enabled) return apiOk({ comments: [], policy: { enabled: false, allowGuests: false, maxLength: policy.maxLength } }, "Comments are disabled.");
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") || 20) || 20));
  const where = { contentType: target.contentType, contentId: target.contentId, parentId: null, status: "approved" };
  const [rows, total] = await Promise.all([
    db.websiteComment.findMany({ where, orderBy: { createdAt: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
      include: { replies: { where: { status: "approved" }, orderBy: { createdAt: "asc" }, take: 100 } },
    }),
    db.websiteComment.count({ where }),
  ]);
  const authorIds = rows.flatMap((row) => [row.authorId, ...row.replies.map((reply) => reply.authorId)]).filter((id): id is string => !!id);
  const names = await safeDisplayNames(authorIds, "");
  const present = (comment: typeof rows[number] | typeof rows[number]["replies"][number]) => ({
    id: comment.id, parentId: comment.parentId, body: comment.body,
    authorName: comment.authorId ? names.get(comment.authorId) || "Community member" : comment.guestName || "Guest",
    isGuest: !comment.authorId, createdAt: comment.createdAt, replies: [] as { id: string; parentId: string | null; body: string; authorName: string; isGuest: boolean; createdAt: Date; replies: never[] }[],
  });
  return apiOk({ comments: rows.map((row) => ({ ...present(row), replies: row.replies.map(present) })), policy: { enabled: true, allowGuests: policy.allowGuests, maxLength: policy.maxLength } },  "Website comments loaded.", 200, { page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return apiError("Cross-origin comment submissions are not accepted.", 403, "origin_rejected");
  const parsed = await readBoundedJson(req, 64 * 1024);
  if (!parsed.ok) {
    const message = parsed.code === "payload_too_large"
      ? "Comment request body exceeds the 64 KB limit."
      : "Invalid JSON.";
    return apiError(message, parsed.status, parsed.code);
  }
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return apiError("Invalid JSON.", 400, "invalid_json");
  }
  const body = parsed.value as Record<string, unknown>;
  const target = await findPublishedCommentTarget(body.contentType, body.slug);
  if (!target) return apiError("Published content not found.", 404, "not_found");
  const policy = await getWebsiteCommentPolicy();
  if (!policy.enabled) return apiError("Comments are disabled for this site.", 403, "comments_disabled");
  const honey = typeof body.website === "string" ? body.website.trim() : "";
  if (honey) return NextResponse.json({ success: true, message: "Comment received for review.", data: { status: "pending" }, meta: {}, errors: [] }, { status: 202 });
  const session = await getSessionFromRequest(req);
  const isGuest = !session;
  if (isGuest && !policy.allowGuests) return apiError("Sign in to comment on this content.", 401, "sign_in_required");
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text || text.length > policy.maxLength) return apiError(`Comment text must be 1–${policy.maxLength} characters.`, 400, "invalid_comment");
  const links = countLinks(text);
  if (links > Math.max(0, policy.maxLinks) + 5) return apiError("Comment contains too many links.", 400, "too_many_links");
  let parentId: string | null = typeof body.parentId === "string" ? body.parentId : null;
  if (parentId) {
    const parent = await db.websiteComment.findFirst({ where: { id: parentId, contentType: target.contentType, contentId: target.contentId, status: "approved" }, select: { id: true, parentId: true } });
    if (!parent) return apiError("Reply target not found.", 404, "reply_target_not_found");
    parentId = parent.parentId || parent.id;
  }
  const guestName = isGuest ? (typeof body.name === "string" ? body.name.trim().slice(0, 100) : "") : null;
  const guestEmail = isGuest ? normalizeGuestEmail(typeof body.email === "string" ? body.email : "") : null;
  if (isGuest && (!guestName || guestName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail || ""))) return apiError("A name and valid email are required for guest comments.", 400, "guest_details_required");
  const ipHash = createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 32);
  if (isGuest) {
    const [ipLimit, emailLimit] = await Promise.all([
      checkContentRateLimit("website.comment.guest.ip", ipHash, 5, 60 * 60_000),
      checkContentRateLimit("website.comment.guest.email", guestEmail!, 3, 60 * 60_000),
    ]);
    if (!ipLimit.allowed || !emailLimit.allowed) return apiError("Comment rate limit reached. Please try again later.", 429, "rate_limited");
    const duplicate = await db.websiteComment.count({ where: { contentType: target.contentType, contentId: target.contentId, ipHash, body: text, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) } } });
    if (duplicate) return apiError("Duplicate comments are not accepted.", 409, "duplicate_comment");
  } else {
    const limit = await checkContentRateLimit("website.comment.user", session.userId, 30, 60 * 60_000);
    if (!limit.allowed) return apiError("Comment rate limit reached.", 429, "rate_limited");
  }
  const suspicious = links > policy.maxLinks || hasBlockedWords(text, policy.blockedWords) || /(.)\1{12,}/u.test(text);
  const requiresReview = isGuest ? policy.guestModerationRequired : policy.authenticatedModerationRequired;
  const status = requiresReview || suspicious ? "pending" : "approved";
  const comment = await db.websiteComment.create({ data: {
    contentType: target.contentType, contentId: target.contentId, targetSlug: target.slug, parentId,
    authorId: session?.userId ?? null, guestName, guestEmail, body: text, status, ipHash,
    ...(status === "approved" ? { approvedAt: new Date() } : {}),
  } });
  await recordWebsiteCommentAction({ actorId: session?.userId, commentId: comment.id, action: "comment.created", details: { contentType: target.contentType, targetSlug: target.slug, status, guest: isGuest } });
  if (status === "approved" && parentId) {
    const parent = await db.websiteComment.findUnique({ where: { id: parentId }, select: { authorId: true } });
    if (parent?.authorId && parent.authorId !== session?.userId) await notifyUsers([parent.authorId], "New reply to your website comment", `Someone replied to your comment on “${target.title}”.`, target.contentType === "article" ? `/articles/${target.slug}` : `/content/${target.slug}`);
  }
  return apiOk({ id: comment.id, status, message: status === "approved" ? "Comment posted." : "Comment received and awaiting moderation." }, status === "approved" ? "Comment posted." : "Comment received for review.", 201);
}
