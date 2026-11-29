import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, notifyUsers, recordWebsiteCommentAction } from "@/lib/community/server";
import { fail, ok, writeAudit } from "@/lib/admin-api-server";

type Context = { params: Promise<{ commentId: string }> };
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "website_comments.view");
  if (guard.denied) return guard.response;
  const { commentId } = await ctx.params;
  const comment = await db.websiteComment.findUnique({ where: { id: commentId }, include: { replies: { orderBy: { createdAt: "asc" } }, reports: { orderBy: { createdAt: "desc" } } } });
  if (!comment) return fail("Comment not found.", ["not_found"], 404);
  const audit = await db.websiteCommentAudit.findMany({ where: { commentId }, orderBy: { createdAt: "desc" }, take: 100 });
  return ok({ comment, audit }, "Comment detail loaded.");
}

export async function PATCH(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "website_comments.moderate");
  if (guard.denied) return guard.response;
  const { commentId } = await ctx.params;
  const existing = await db.websiteComment.findUnique({ where: { id: commentId } });
  if (!existing) return fail("Comment not found.", ["not_found"], 404);
  const body = await readBoundedJsonOrThrow(req, 64 * 1024).catch(() => null) as { action?: unknown; text?: unknown } | null;
  const action = typeof body?.action === "string" ? body.action : "";
  if (action === "reply") {
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 5000) return fail("Staff reply must be 1–5000 characters.", ["invalid_reply"], 400);
    if (existing.status !== "approved") return fail("Approve or restore the comment before posting a public staff reply.", ["comment_not_public", existing.status], 409);
    const reply = await db.websiteComment.create({ data: {
      contentType: existing.contentType, contentId: existing.contentId, targetSlug: existing.targetSlug,
      parentId: existing.parentId || existing.id, authorId: guard.session.userId, body: text,
      status: "approved", approvedAt: new Date(),
    } });
    await recordWebsiteCommentAction({ actorId: guard.session.userId, commentId: reply.id, action: "staff.replied", details: { parentCommentId: existing.id } });
    await writeAudit(guard.session, "website_comment.staff_reply", "WebsiteComment", reply.id, { parentCommentId: existing.id });
    if (existing.authorId && existing.authorId !== guard.session.userId) await notifyUsers([existing.authorId], "A staff member replied to your comment", `Staff replied to your comment on ${existing.targetSlug}.`, existing.contentType === "article" ? `/articles/${existing.targetSlug}` : `/content/${existing.targetSlug}`);
    return ok({ reply }, "Staff reply posted.", {}, 201);
  }
  if (!["approve", "hide", "restore", "delete"].includes(action)) return apiError("Unsupported moderation action.", 400, "invalid_action");
  if (action === "approve" && existing.status !== "pending") return fail("Only pending comments can be approved; restore hidden comments instead.", ["invalid_transition"], 409);
  if (action === "restore" && existing.status !== "hidden" && existing.status !== "deleted") return fail("Only hidden or deleted comments can be restored.", ["invalid_transition"], 409);
  if (action === "hide" && existing.status === "deleted") return fail("Deleted comments cannot be hidden.", ["invalid_transition"], 409);
  const status = action === "approve" || action === "restore" ? "approved" : action === "hide" ? "hidden" : "deleted";
  const updated = await db.websiteComment.update({ where: { id: commentId }, data: {
    status,
    ...(status === "approved" ? { approvedAt: existing.approvedAt ?? new Date() } : {}),
  } });
  await recordWebsiteCommentAction({ actorId: guard.session.userId, commentId, action: `moderation.${action}`, details: { previousStatus: existing.status, status } });
  await writeAudit(guard.session, `website_comment.${action}`, "WebsiteComment", commentId, { previousStatus: existing.status, status });
  if (status === "approved" && existing.authorId && existing.authorId !== guard.session.userId) await notifyUsers([existing.authorId], "Your website comment is approved", `Your comment on ${existing.targetSlug} is now visible.`, existing.contentType === "article" ? `/articles/${existing.targetSlug}` : `/content/${existing.targetSlug}`);
  return ok({ comment: updated }, `Comment ${action}d.`);
}
