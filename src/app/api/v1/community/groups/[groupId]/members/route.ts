import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess, notifyUsers, recordCommunityAction, safeDisplayNames } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string }> };

export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canRead) return apiError("Group not found.", 404, "not_found");
  const canSee = access.activeMember || access.canModerate;
  if (!canSee) return apiError("Join the group to view its members.", 403, "membership_required");
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 80);
  const rows = await db.communityMembership.findMany({
    where: { groupId, status: { in: access.canModerate ? ["active", "requested", "banned"] : ["active"] } },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }], take: 100,
  });
  const names = await safeDisplayNames(rows.map((row) => row.userId), auth.user.userId);
  const users = q ? await db.user.findMany({ where: { id: { in: rows.map((row) => row.userId) }, name: { contains: q } }, select: { id: true } }) : null;
  const matched = users ? new Set(users.map((user) => user.id)) : null;
  return apiOk({ members: rows.filter((row) => !matched || matched.has(row.userId)).map((row) => ({
    userId: row.userId, name: names.get(row.userId) || "Community member", role: row.role,
    status: row.status, joinedAt: row.joinedAt,
  })) });
}

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group) return apiError("Group not found.", 404, "not_found");
  if (!access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const input = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { action?: string; userId?: string; role?: string } | null;
  if (!input?.action || !input.userId || input.userId === auth.user.userId) return apiError("A different member and action are required.", 400, "invalid_action");
  const target = await db.communityMembership.findUnique({ where: { groupId_userId: { groupId, userId: input.userId } } });
  if (!target) return apiError("Membership not found.", 404, "not_found");
  const ownerCanManage = access.group.ownerId === auth.user.userId || access.membership?.role === "owner" || access.platformModerator;
  if ((target.role === "owner" || ["promote", "demote"].includes(input.action)) && !ownerCanManage) {
    return apiError("Only the group owner or a platform moderator can change moderator roles.", 403, "owner_required");
  }
  if (target.role === "owner" && !access.platformModerator) return apiError("Group ownership cannot be changed from this action.", 409, "owner_protected");
  let data: { role?: string; status?: string } | null = null;
  switch (input.action) {
    case "approve":
      if (target.status !== "requested") return apiError("This membership is not awaiting approval.", 409, "not_requested");
      data = { status: "active" };
      break;
    case "promote":
      if (target.status !== "active") return apiError("Only active members can be promoted.", 409, "not_active");
      data = { role: "moderator" };
      break;
    case "demote":
      if (target.status !== "active" || target.role !== "moderator") return apiError("Only an active moderator can be demoted.", 409, "not_moderator");
      data = { role: "member" };
      break;
    case "remove": data = { status: "removed", role: "member" }; break;
    case "ban": data = { status: "banned", role: "member" }; break;
    case "unban":
      if (target.status !== "banned") return apiError("Member is not banned.", 409, "not_banned");
      data = { status: "removed", role: "member" };
      break;
    default: return apiError("Unsupported membership action.", 400, "invalid_action");
  }
  const updated = await db.communityMembership.update({ where: { id: target.id }, data: { ...data, updatedAt: new Date() } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: `membership.${input.action}`, targetType: "CommunityMembership", targetId: target.id, details: { memberId: input.userId, previousStatus: target.status, status: updated.status, role: updated.role } });
  await notifyUsers([input.userId], `Group membership ${input.action}`, `${auth.user.name} ${input.action}d your membership in ${access.group.name}.`, `/community/groups/${groupId}`);
  return apiOk({ userId: updated.userId, role: updated.role, status: updated.status }, "Membership updated.");
}
