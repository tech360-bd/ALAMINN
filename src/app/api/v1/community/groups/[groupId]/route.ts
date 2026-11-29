import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasPermission } from "@/lib/rbac";
import { apiError, apiOk, loadGroupAccess, recordCommunityAction, safeDisplayNames } from "@/lib/community/server";

type Context = { params: Promise<{ groupId: string }> };
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canRead) return apiError("Group not found.", 404, "not_found");
  const [memberCount, postCount, members] = await Promise.all([
    db.communityMembership.count({ where: { groupId, status: "active" } }),
    db.communityPost.count({ where: { groupId, status: "published" } }),
    access.activeMember || access.canModerate
      ? db.communityMembership.findMany({ where: { groupId, status: "active" }, orderBy: [{ role: "asc" }, { joinedAt: "asc" }], take: 100, select: { userId: true, role: true, joinedAt: true } })
      : Promise.resolve([]),
  ]);
  const names = await safeDisplayNames(members.map((member) => member.userId), auth.user.userId);
  const group = access.group;
  return apiOk({
    group: {
      id: group.id, slug: group.slug, name: group.name, description: group.description,
      visibility: group.visibility, discoverable: group.discoverable, joinPolicy: group.joinPolicy,
      postsModerated: group.postsModerated, status: group.status, ownerId: group.ownerId,
      createdAt: group.createdAt, updatedAt: group.updatedAt,
      memberCount, postCount,
    },
    membership: access.membership ? { role: access.membership.role, status: access.membership.status } : null,
    viewerId: auth.user.userId,
    canRead: access.canRead,
    canPost: access.activeMember && group.status === "active",
    canModerate: access.canModerate,
    canManagePlatform: hasPermission(auth.user.role, "community.moderate"),
    members: members.map((member) => ({ userId: member.userId, name: names.get(member.userId) || "Community member", role: member.role, joinedAt: member.joinedAt })),
  });
}

export async function PATCH(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group) return apiError("Group not found.", 404, "not_found");
  const isOwner = access.group.ownerId === auth.user.userId || access.membership?.role === "owner";
  if (!access.canModerate || (!isOwner && !access.platformModerator)) return apiError("Group owner or moderator permission required.", 403, "forbidden");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as Record<string, unknown> | null;
  if (!body) return apiError("Invalid JSON.", 400, "invalid_json");
  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length < 3 || body.name.trim().length > 100) return apiError("Group name must be 3–100 characters.", 400, "invalid_name");
    data.name = body.name.trim();
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.length > 2000) return apiError("Group description is too long.", 400, "invalid_description");
    data.description = body.description.trim();
  }
  if (body.visibility !== undefined) {
    if (body.visibility !== "public" && body.visibility !== "private") return apiError("Visibility must be public or private.", 400, "invalid_visibility");
    data.visibility = body.visibility;
  }
  if (body.discoverable !== undefined) data.discoverable = body.discoverable === true;
  if (body.joinPolicy !== undefined) {
    if (!isOwner) return apiError("Only the owner can change join policy.", 403, "owner_required");
    if (!["open", "approval", "closed"].includes(String(body.joinPolicy))) return apiError("Invalid join policy.", 400, "invalid_join_policy");
    data.joinPolicy = body.joinPolicy;
  }
  if (body.postsModerated !== undefined) {
    if (!isOwner) return apiError("Only the owner can change post moderation policy.", 403, "owner_required");
    data.postsModerated = body.postsModerated === true;
  }
  if (body.status !== undefined) {
    if (!hasPermission(auth.user.role, "community.moderate") && !isOwner) return apiError("Only a group owner or platform moderator can lock or archive a group.", 403, "owner_required");
    if (!["active", "locked", "archived"].includes(String(body.status))) return apiError("Invalid group status.", 400, "invalid_status");
    data.status = body.status;
  }
  if (!Object.keys(data).length) return apiError("No valid changes supplied.", 400, "empty_update");
  const updated = await db.communityGroup.update({ where: { id: groupId }, data });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: "group.updated", targetType: "CommunityGroup", targetId: groupId, details: { fields: Object.keys(data), status: updated.status } });
  return apiOk({ group: updated }, "Group updated.");
}
