import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { articleUpdateData } from "@/lib/journal/admin";
import {
  MediaConflictError,
  editorialVisibility,
  galleryUrls,
  rewritten,
  rewrittenGallery,
  syncMediaForRecord,
} from "@/lib/journal/media";

export const dynamic = "force-dynamic";

interface RouteCtx { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "articles.view");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const item = await db.article.findUnique({ where: { id } });
  if (!item) return fail("Article not found.", ["not_found"], 404);
  return ok(item);
}

/**
 * PUT /api/v1/admin/articles/[id] — save an article or journal story.
 * Only the keys the request sends are written, so saving a draft never
 * changes the status or the visibility. Moving a record to `published`
 * needs the publish permission.
 */
export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "articles.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const existing = await db.article.findUnique({ where: { id } });
  if (!existing) return fail("Article not found.", ["not_found"], 404);

  const parsed = articleUpdateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const data = parsed.value;

  const publishing = data.status === "published" && existing.status !== "published";
  if (publishing) {
    const publishGuard = await requirePermission(req, "articles.publish");
    if (publishGuard.denied) return publishGuard.response;
  }

  const nextStatus = typeof data.status === "string" ? data.status : existing.status;
  const nextVisibility = typeof data.visibility === "string" ? data.visibility : existing.visibility;
  const nextCover = data.coverMedia !== undefined ? (data.coverMedia as string | null) : existing.coverMedia;
  const nextGallery = data.gallery !== undefined ? (data.gallery as string) : existing.gallery;

  try {
    const media = await syncMediaForRecord(db, {
      urls: [nextCover, ...galleryUrls(nextGallery)],
      visibility: editorialVisibility(nextStatus, nextVisibility),
      exclude: (ref) => ref.kind === "article" && ref.id === id,
    });
    const updated = await db.article.update({
      where: { id },
      data: {
        ...data,
        coverMedia: rewritten(nextCover, media.rewrites),
        gallery: rewrittenGallery(nextGallery, media.rewrites),
      },
    });
    await writeAudit(guard.session, publishing ? "article.publish" : "article.update", "Article", id, {
      status: updated.status,
      visibility: updated.visibility,
      journalSection: updated.journalSection,
    });
    return ok(updated, "Article updated.", { warnings: media.warnings });
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail("Failed to update article.", [serverErrorId(e, "v1/admin/articles/[id]")], 500);
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "articles.delete");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    await db.article.delete({ where: { id } });
    await writeAudit(guard.session, "article.delete", "Article", id);
    return NextResponse.json({ success: true, message: "Article deleted.", data: null, meta: {}, errors: [] });
  } catch (e) {
    return fail("Failed to delete article.", [serverErrorId(e, "v1/admin/articles/[id]")], 500);
  }
}
