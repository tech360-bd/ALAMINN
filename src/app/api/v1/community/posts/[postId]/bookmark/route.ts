import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess } from "@/lib/community/server";

type Context = { params: Promise<{ postId: string }> };
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId } });
  if (!post || post.status !== "published") return apiError("Post not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return apiError("Post not found.", 404, "not_found");
  await db.communityBookmark.upsert({ where: { postId_userId: { postId, userId: auth.user.userId } }, create: { postId, userId: auth.user.userId }, update: {} });
  return apiOk({ bookmarked: true }, "Post saved.");
}

export async function DELETE(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { postId } = await ctx.params;
  const post = await db.communityPost.findUnique({ where: { id: postId } });
  if (!post) return apiError("Post not found.", 404, "not_found");
  const access = await loadGroupAccess(post.groupId, auth.user);
  if (!access.canRead) return apiError("Post not found.", 404, "not_found");
  await db.communityBookmark.deleteMany({ where: { postId, userId: auth.user.userId } });
  return apiOk({ bookmarked: false }, "Post removed from saved items.");
}
