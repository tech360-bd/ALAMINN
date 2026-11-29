import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { db } from "@/lib/db";
import {
  apiError, apiOk, checkContentRateLimit, getCommunityPolicy, recordCommunityAction,
} from "@/lib/community/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") || 20) || 20));
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const mine = url.searchParams.get("mine") === "1";
  const visibilityFilter = mine
    ? { members: { some: { userId: auth.user.userId, status: { in: ["active", "requested"] } } } }
    : { OR: [
        { visibility: "public" },
        { visibility: "private", discoverable: true },
        { members: { some: { userId: auth.user.userId, status: "active" } } },
      ] };
  const where = {
    status: "active",
    ...(q ? { AND: [{ OR: [{ name: { contains: q } }, { description: { contains: q } }] }, visibilityFilter] } : visibilityFilter),
  };
  // `mine` has its own filter; for discover mode, keep private groups visible only as a summary card.
  const rows = await db.communityGroup.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: { _count: { select: { members: { where: { status: "active" } }, posts: { where: { status: "published" } } } } },
  });
  const memberships = await db.communityMembership.findMany({
    where: { userId: auth.user.userId, groupId: { in: rows.map((row) => row.id) } },
    select: { groupId: true, role: true, status: true },
  });
  const byGroup = new Map(memberships.map((m) => [m.groupId, m]));
  const data = rows.map((group) => {
    const membership = byGroup.get(group.id) ?? null;
    const canSeeCounts = group.visibility === "public" || membership?.status === "active" || group.ownerId === auth.user!.userId;
    return {
      id: group.id, slug: group.slug, name: group.name, description: group.description,
      visibility: group.visibility, discoverable: group.discoverable, joinPolicy: group.joinPolicy,
      postsModerated: group.postsModerated, status: group.status, ownerId: group.ownerId,
      createdAt: group.createdAt, updatedAt: group.updatedAt,
      memberCount: canSeeCounts ? group._count.members : null,
      postCount: canSeeCounts ? group._count.posts : null,
      membership: membership ? { role: membership.role, status: membership.status } : null,
    };
  });
  const total = await db.communityGroup.count({ where });
  return apiOk({ groups: data }, "Community groups loaded.", 200, { page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const policy = await getCommunityPolicy();
  if (policy.groupCreation === "closed") return apiError("Group creation is currently closed.", 403, "group_creation_closed");
  if (policy.groupCreation === "moderator_only" && !hasPermission(auth.user.role, "community.moderate")) {
    return apiError("Only community moderators can create groups.", 403, "moderator_required");
  }
  const rate = await checkContentRateLimit("community.group.create", auth.user.userId, 3, 24 * 60 * 60_000);
  if (!rate.allowed) return apiError("Group creation rate limit reached.", 429, "rate_limited");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.name !== "string") return apiError("A group name is required.", 400, "name_required");
  const name = body.name.trim().slice(0, 100);
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
  const visibility = body.visibility === "private" ? "private" : body.visibility === "public" ? "public" : null;
  if (name.length < 3 || !visibility) return apiError("Provide a group name (3–100 characters) and a public/private visibility.", 400, "invalid_group");
  const ownedCount = await db.communityGroup.count({ where: { ownerId: auth.user.userId, status: { not: "archived" } } });
  if (ownedCount >= policy.maxGroupsPerUser) return apiError("You have reached the active group limit.", 409, "group_limit");
  const slug = `${slugify(typeof body.slug === "string" ? body.slug : name)}-${randomUUID().slice(0, 8)}`;
  const joinPolicy = body.joinPolicy === "approval" || body.joinPolicy === "closed" ? body.joinPolicy : policy.defaultJoinPolicy;
  const discoverable = visibility === "public" || (typeof body.discoverable === "boolean" ? body.discoverable : policy.privateGroupsDiscoverable);
  const postsModerated = typeof body.postsModerated === "boolean" ? body.postsModerated : policy.moderateNewPostsByDefault;
  const group = await db.$transaction(async (tx) => {
    const created = await tx.communityGroup.create({ data: {
      slug, name, description, visibility, discoverable, joinPolicy, postsModerated,
      ownerId: auth.user!.userId,
    } });
    await tx.communityMembership.create({ data: {
      groupId: created.id, userId: auth.user!.userId, role: "owner", status: "active",
    } });
    return created;
  });
  await recordCommunityAction({ actorId: auth.user.userId, groupId: group.id, action: "group.created", targetType: "CommunityGroup", targetId: group.id, details: { visibility, joinPolicy } });
  return apiOk({ group, membership: { role: "owner", status: "active" } }, "Group created.", 201);
}
