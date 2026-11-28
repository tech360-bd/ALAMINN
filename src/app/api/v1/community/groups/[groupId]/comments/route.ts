import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess, safeDisplayNames } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string }> };
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || "pending";
  if (!["pending", "published", "hidden", "deleted", "all"].includes(status)) return apiError("Invalid comment status filter.", 400, "invalid_status");
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || 50) || 50));
  const where = { post: { groupId }, ...(status === "all" ? {} : { status }) };
  const [comments, total] = await Promise.all([
    db.communityComment.findMany({ where, orderBy: { createdAt: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
      include: { post: { select: { id: true, body: true, status: true } } },
    }),
    db.communityComment.count({ where }),
  ]);
  const names = await safeDisplayNames(comments.map((comment) => comment.authorId), auth.user.userId);
  return apiOk({ comments: comments.map((comment) => ({
    id: comment.id, postId: comment.postId, parentId: comment.parentId,
    authorId: comment.authorId, authorName: names.get(comment.authorId) || "Community member",
    body: comment.body, status: comment.status, createdAt: comment.createdAt,
    post: comment.post,
  })) }, "Group comments loaded.", 200, { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}
