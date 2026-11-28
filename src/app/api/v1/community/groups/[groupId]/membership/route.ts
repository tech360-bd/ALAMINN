import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, loadGroupAccess, notifyUsers, recordCommunityAction } from "@/lib/community/server";

type Context = { params: Promise<{ groupId: string }> };
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const group = await db.communityGroup.findUnique({ where: { id: groupId } });
  if (!group || group.status !== "active") return apiError("Group is unavailable.", 404, "not_found");
  const prior = await db.communityMembership.findUnique({ where: { groupId_userId: { groupId, userId: auth.user.userId } } });
  if (prior?.status === "banned") return apiError("You are not permitted to join this group.", 403, "membership_banned");
  if (prior?.status === "active") return apiOk({ status: "active", role: prior.role }, "You are already a member.");
  if (group.joinPolicy === "closed") return apiError("This group is not accepting new members.", 403, "joining_closed");
  const rate = await checkContentRateLimit("community.group.join", auth.user.userId, 20, 60 * 60_000);
  if (!rate.allowed) return apiError("Membership request rate limit reached.", 429, "rate_limited");
  const nextStatus = group.joinPolicy === "approval" || (group.visibility === "private" && group.joinPolicy !== "open") ? "requested" : "active";
  const membership = await db.communityMembership.upsert({
    where: { groupId_userId: { groupId, userId: auth.user.userId } },
    create: { groupId, userId: auth.user.userId, role: "member", status: nextStatus },
    update: { role: "member", status: nextStatus, updatedAt: new Date(), joinedAt: nextStatus === "active" ? new Date() : undefined },
  });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: nextStatus === "active" ? "membership.joined" : "membership.requested", targetType: "CommunityMembership", targetId: membership.id });
  if (nextStatus === "requested") {
    const owners = await db.communityMembership.findMany({ where: { groupId, status: "active", role: { in: ["owner", "moderator"] } }, select: { userId: true }, take: 50 });
    await notifyUsers(owners.map((m) => m.userId), "Group join request", `${auth.user.name} requested to join ${group.name}.`, `/community/groups/${groupId}`);
  }
  return apiOk({ status: membership.status, role: membership.role }, nextStatus === "active" ? "You joined the group." : "Join request submitted.", nextStatus === "active" ? 200 : 202);
}

export async function DELETE(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.membership || access.membership.status !== "active") return apiError("Active membership not found.", 404, "not_found");
  if (access.membership.role === "owner") {
    const otherOwners = await db.communityMembership.count({ where: { groupId, status: "active", role: "owner", userId: { not: auth.user.userId } } });
    if (!otherOwners) return apiError("Transfer group ownership before leaving.", 409, "owner_transfer_required");
  }
  await db.communityMembership.update({ where: { groupId_userId: { groupId, userId: auth.user.userId } }, data: { status: "removed", role: "member", updatedAt: new Date() } });
  await recordCommunityAction({ actorId: auth.user.userId, groupId, action: "membership.left", targetType: "CommunityGroup", targetId: groupId });
  return apiOk({ left: true }, "You left the group.");
}
