import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, pagination, searchWhere, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { articleCreateData } from "@/lib/journal/admin";
import {
  MediaConflictError,
  editorialVisibility,
  galleryUrls,
  rewritten,
  rewrittenGallery,
  syncMediaForRecord,
} from "@/lib/journal/media";
import { ARTICLE_KIND_VALUES } from "@/lib/journal/admin";
import { VISIBILITIES } from "@/lib/journal/visibility";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/articles — every article and journal story, for the
 * editor. Optional filters: `kind` (article | life | travel | social |
 * research), `visibility`, `status`, `category` and `q`.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "articles.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || null;
  const status = url.searchParams.get("status");
  const category = url.searchParams.get("category");
  const kind = url.searchParams.get("kind");
  const visibility = url.searchParams.get("visibility");
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...searchWhere(q, ["title", "slug", "summary"]),
    ...(status && status !== "all" ? { status } : {}),
    ...(category && category !== "all" ? { category } : {}),
    ...(kind && kind !== "all" && (ARTICLE_KIND_VALUES as readonly string[]).includes(kind)
      ? { journalSection: kind }
      : {}),
    ...(visibility && visibility !== "all" && (VISIBILITIES as readonly string[]).includes(visibility)
      ? { visibility }
      : {}),
  };
  const [items, total] = await Promise.all([
    db.article.findMany({ where, orderBy: { publishedAt: "desc" }, skip, take }),
    db.article.count({ where }),
  ]);
  return ok(items, "Articles loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}

/**
 * POST /api/v1/admin/articles — create an article or a journal story.
 * The record gets exactly the status and visibility the request names; a
 * request that names neither gets a private draft. Nothing here publishes
 * on its own.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "articles.create");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = articleCreateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const { cover, ...value } = parsed.value;
  try {
    const media = await syncMediaForRecord(db, {
      urls: [cover.url, ...galleryUrls(value.gallery)],
      visibility: editorialVisibility(value.status, value.visibility),
    });
    const article = await db.article.create({
      data: {
        ...value,
        coverMedia: rewritten(cover.url, media.rewrites),
        coverAlt: cover.alt,
        coverFocus: cover.focus,
        coverCaption: cover.caption,
        coverRatio: cover.ratio,
        gallery: rewrittenGallery(value.gallery, media.rewrites),
      },
    });
    await writeAudit(guard.session, "article.create", "Article", article.id, {
      slug: article.slug,
      status: article.status,
      visibility: article.visibility,
      journalSection: article.journalSection,
    });
    return ok(article, "Article created.", { warnings: media.warnings }, 201);
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail("Failed to create article.", [serverErrorId(e, "v1/admin/articles")], 500);
  }
}
