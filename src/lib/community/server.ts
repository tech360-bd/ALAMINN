import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Session } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { verifySameOrigin } from "@/lib/security/csrf";

export const COMMUNITY_POLICY_KEY = "community.policy.v1";
export const WEBSITE_COMMENTS_POLICY_KEY = "website-comments.policy.v1";

export type CommunityPolicy = {
  groupCreation: "open" | "moderator_only" | "closed";
  defaultJoinPolicy: "open" | "approval";
  privateGroupsDiscoverable: boolean;
  moderateNewPostsByDefault: boolean;
  maxGroupsPerUser: number;
  maxPostLength: number;
  maxCommentLength: number;
  blockedWords: string[];
};

export const DEFAULT_COMMUNITY_POLICY: CommunityPolicy = {
  groupCreation: "open",
  defaultJoinPolicy: "open",
  privateGroupsDiscoverable: true,
  moderateNewPostsByDefault: false,
  maxGroupsPerUser: 8,
  maxPostLength: 12000,
  maxCommentLength: 4000,
  blockedWords: [],
};

export type WebsiteCommentPolicy = {
  enabled: boolean;
  allowGuests: boolean;
  guestModerationRequired: boolean;
  authenticatedModerationRequired: boolean;
  maxLength: number;
  maxLinks: number;
  blockedWords: string[];
};

export const DEFAULT_WEBSITE_COMMENT_POLICY: WebsiteCommentPolicy = {
  enabled: true,
  allowGuests: true,
  guestModerationRequired: true,
  authenticatedModerationRequired: false,
  maxLength: 5000,
  maxLinks: 2,
  blockedWords: [],
};

async function readPolicy<T extends Record<string, unknown>>(key: string, fallback: T): Promise<T> {
  const row = await db.setting.findUnique({ where: { key }, select: { value: true } }).catch(() => null);
  if (!row?.value) return fallback;
  try {
    const value = JSON.parse(row.value) as Record<string, unknown>;
    return { ...fallback, ...value } as T;
  } catch {
    return fallback;
  }
}

export async function getCommunityPolicy() {
  return readPolicy(COMMUNITY_POLICY_KEY, DEFAULT_COMMUNITY_POLICY as unknown as Record<string, unknown>) as Promise<CommunityPolicy>;
}

export async function getWebsiteCommentPolicy() {
  return readPolicy(WEBSITE_COMMENTS_POLICY_KEY, DEFAULT_WEBSITE_COMMENT_POLICY as unknown as Record<string, unknown>) as Promise<WebsiteCommentPolicy>;
}

export async function savePolicy<T extends object>(key: string, value: T) {
  const encoded = JSON.stringify(value);
  return db.setting.upsert({ where: { key }, create: { key, value: encoded }, update: { value: encoded } });
}

export function isCommunityModerator(session: Session, membership?: { role: string; status: string } | null) {
  return hasPermission(session.role, "community.moderate") ||
    (membership?.status === "active" && (membership.role === "owner" || membership.role === "moderator"));
}

export async function loadGroupAccess(groupId: string, session: Session) {
  const [group, membership] = await Promise.all([
    db.communityGroup.findUnique({ where: { id: groupId } }),
    db.communityMembership.findUnique({ where: { groupId_userId: { groupId, userId: session.userId } } }),
  ]);
  const platformModerator = hasPermission(session.role, "community.moderate");
  const groupModerator = membership?.status === "active" && (membership.role === "owner" || membership.role === "moderator");
  const activeMember = membership?.status === "active";
  const archivedOwner = group?.status === "archived" && (group.ownerId === session.userId || platformModerator);
  const canRead = !!group && (group.status !== "archived" || archivedOwner) &&
    (group.visibility === "public" || activeMember || platformModerator);
  return { group, membership, activeMember, groupModerator: !!groupModerator, platformModerator, canModerate: !!groupModerator || platformModerator, canRead };
}

export async function blockedUserIds(userId: string): Promise<string[]> {
  const rows = await db.communityBlock.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
    take: 1000,
  });
  return rows.map((row) => row.blockerId === userId ? row.blockedId : row.blockerId);
}

export async function usersAreBlocked(a: string, b: string): Promise<boolean> {
  if (a === b) return false;
  return !!(await db.communityBlock.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { id: true },
  }));
}

/** Persistent database-backed fixed-window limiter. Only a one-way hash of each key is stored. */
let rateLimitOps = 0;
export async function checkContentRateLimit(scope: string, key: string, limit: number, windowMs: number) {
  const now = new Date();
  const keyHash = createHash("sha256").update(`${scope}\u0000${key}`).digest("hex");
  if (++rateLimitOps % 100 === 0) {
    await db.contentRateLimitBucket.deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } } }).catch(() => undefined);
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await db.contentRateLimitBucket.findUnique({ where: { scope_keyHash: { scope, keyHash } } });
    const resetAt = new Date(now.getTime() + windowMs);
    if (!existing) {
      try {
        await db.contentRateLimitBucket.create({ data: { scope, keyHash, count: 1, resetAt, updatedAt: now } });
        return { allowed: true, retryAfterSec: 0 };
      } catch (error) {
        if ((error as { code?: string })?.code === "P2002") continue;
        throw error;
      }
    }
    if (existing.resetAt.getTime() <= now.getTime()) {
      const changed = await db.contentRateLimitBucket.updateMany({
        where: { id: existing.id, count: existing.count, resetAt: existing.resetAt },
        data: { count: 1, resetAt, updatedAt: now },
      });
      if (changed.count) return { allowed: true, retryAfterSec: 0 };
      continue;
    }
    const changed = await db.contentRateLimitBucket.updateMany({
      where: { id: existing.id, count: existing.count, resetAt: existing.resetAt },
      data: { count: { increment: 1 }, updatedAt: now },
    });
    if (changed.count) {
      const nextCount = existing.count + 1;
      return { allowed: nextCount <= limit, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt.getTime() - now.getTime()) / 1000)) };
    }
  }
  return { allowed: false, retryAfterSec: 2 };
}

export async function recordCommunityAction(input: {
  actorId?: string | null;
  groupId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
}) {
  const encoded = input.details ? JSON.stringify(input.details).slice(0, 4000) : null;
  await db.communityModerationHistory.create({
    data: {
      actorId: input.actorId ?? null,
      groupId: input.groupId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      details: encoded,
    },
  }).catch(() => undefined);
  await db.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: `community.${input.action}`,
      resource: input.targetType,
      resourceId: input.targetId,
      meta: encoded,
    },
  }).catch(() => undefined);
}

export async function recordWebsiteCommentAction(input: {
  actorId?: string | null;
  commentId: string;
  action: string;
  details?: Record<string, unknown>;
}) {
  const encoded = input.details ? JSON.stringify(input.details).slice(0, 4000) : null;
  await db.websiteCommentAudit.create({
    data: { commentId: input.commentId, actorId: input.actorId ?? null, action: input.action, details: encoded },
  }).catch(() => undefined);
  await db.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: `website_comment.${input.action}`,
      resource: "WebsiteComment",
      resourceId: input.commentId,
      meta: encoded,
    },
  }).catch(() => undefined);
}

export async function notifyUsers(userIds: string[], title: string, message: string, link: string) {
  const uniqueIds = [...new Set(userIds)].filter(Boolean);
  if (!uniqueIds.length) return;
  const preferences = await db.communityUserSetting.findMany({ where: { userId: { in: uniqueIds }, allowNotifications: false }, select: { userId: true } });
  const optedOut = new Set(preferences.map((row) => row.userId));
  const recipients = uniqueIds.filter((id) => !optedOut.has(id));
  if (!recipients.length) return;
  await db.notification.createMany({ data: recipients.map((userId) => ({
    userId,
    type: "community",
    title: title.slice(0, 120),
    message: message.slice(0, 500),
    link: link.slice(0, 300),
  })) });
}

export async function safeDisplayNames(userIds: string[], viewerId: string) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return new Map<string, string>();
  const [users, settings] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    db.communityUserSetting.findMany({ where: { userId: { in: ids } }, select: { userId: true, profileVisibility: true } }),
  ]);
  const privateIds = new Set(settings.filter((s) => s.profileVisibility === "private").map((s) => s.userId));
  return new Map(users.map((user) => [user.id, privateIds.has(user.id) && user.id !== viewerId ? "Community member" : (user.name || "Community member")]));
}

export function hasBlockedWords(text: string, words: string[]) {
  const normalized = text.toLocaleLowerCase();
  return words.some((word) => word.trim() && normalized.includes(word.trim().toLocaleLowerCase()));
}

/**
 * Same-origin check for public community endpoints. Guests post without a
 * session, and the proxy applies the strict (cookie-aware) policy to requests
 * that carry a session cookie, so a missing Origin is tolerated here.
 */
export function sameOrigin(req: Request) {
  let requestUrl: URL | undefined;
  try { requestUrl = new URL(req.url); } catch { requestUrl = undefined; }
  return verifySameOrigin(req.headers, { requestUrl, strict: false }).ok;
}

export function apiError(message: string, status: number, code = "request_failed", errorId?: string) {
  return NextResponse.json(
    { success: false, error: message, message, data: null, meta: errorId ? { errorId } : {}, errors: [code] },
    { status },
  );
}

export function apiOk(data: unknown, message = "OK", status = 200, meta: Record<string, unknown> = {}) {
  return NextResponse.json({ success: true, message, data, meta, errors: [] }, { status });
}
