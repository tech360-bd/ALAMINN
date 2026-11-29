import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, recordCommunityAction, safeDisplayNames } from "@/lib/community/server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const rows = await db.communityBlock.findMany({ where: { blockerId: auth.user.userId }, orderBy: { createdAt: "desc" }, take: 500 });
  const names = await safeDisplayNames(rows.map((row) => row.blockedId), auth.user.userId);
  return apiOk({ blocks: rows.map((row) => ({ userId: row.blockedId, name: names.get(row.blockedId) || "Community member", createdAt: row.createdAt })) });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { userId?: unknown } | null;
  const blockedId = typeof body?.userId === "string" ? body.userId : "";
  if (!blockedId || blockedId === auth.user.userId) return apiError("Choose another registered member to block.", 400, "invalid_member");
  const user = await db.user.findFirst({ where: { id: blockedId, status: "active" }, select: { id: true } });
  if (!user) return apiError("Member not found.", 404, "not_found");
  const rate = await checkContentRateLimit("community.block", auth.user.userId, 30, 24 * 60 * 60_000);
  if (!rate.allowed) return apiError("Block action rate limit reached.", 429, "rate_limited");
  const block = await db.communityBlock.upsert({ where: { blockerId_blockedId: { blockerId: auth.user.userId, blockedId } }, create: { blockerId: auth.user.userId, blockedId }, update: {} });
  await recordCommunityAction({ actorId: auth.user.userId, action: "user.blocked", targetType: "CommunityBlock", targetId: block.id });
  return apiOk({ userId: blockedId, blocked: true }, "Member blocked.");
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const blockedId = new URL(req.url).searchParams.get("userId") || "";
  if (!blockedId || blockedId === auth.user.userId) return apiError("A blocked member is required.", 400, "invalid_member");
  await db.communityBlock.deleteMany({ where: { blockerId: auth.user.userId, blockedId } });
  await recordCommunityAction({ actorId: auth.user.userId, action: "user.unblocked", targetType: "CommunityBlock", targetId: blockedId });
  return apiOk({ userId: blockedId, blocked: false }, "Member unblocked.");
}
