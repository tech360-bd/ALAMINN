import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, checkContentRateLimit, loadGroupAccess } from "@/lib/community/server";

type Context = { params: Promise<{ postId: string }> };
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId }, include: { group: true, poll: true } });
  if (!post || post.status !== "published" || !post.poll) return apiError("Poll not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return apiError("Poll not found.", 404, "not_found");
  if (!access.activeMember) return apiError("Join the group before voting.", 403, "membership_required");
  if (post.lockedAt || post.group.status !== "active" || (post.poll.endsAt && post.poll.endsAt <= new Date())) return apiError("This poll is closed.", 409, "poll_closed");
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { optionId?: unknown } | null;
  if (typeof body?.optionId !== "string") return apiError("Select a poll option.", 400, "option_required");
  const option = await db.communityPollOption.findFirst({ where: { id: body.optionId, pollId: post.poll.id }, select: { id: true } });
  if (!option) return apiError("Invalid poll option.", 400, "invalid_option");
  const rate = await checkContentRateLimit("community.poll.vote", auth.user.userId, 50, 60 * 60_000);
  if (!rate.allowed) return apiError("Poll voting rate limit reached.", 429, "rate_limited");
  const vote = await db.communityPollVote.upsert({
    where: { pollId_userId: { pollId: post.poll.id, userId: auth.user.userId } },
    create: { pollId: post.poll.id, optionId: option.id, userId: auth.user.userId },
    update: { optionId: option.id },
  });
  return apiOk({ voteId: vote.id, optionId: vote.optionId }, "Your poll vote is recorded.");
}
