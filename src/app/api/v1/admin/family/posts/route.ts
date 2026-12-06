import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { FAMILY_PAGE_ID, ensureFamilyPage } from "@/lib/family/content";
import { familyPostCreateData } from "@/lib/journal/admin";
import {
  MediaConflictError,
  familyPostVisibility,
  galleryUrls,
  rewritten,
  rewrittenGallery,
  syncMediaForRecord,
} from "@/lib/journal/media";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/admin/family/posts — add a family story.
 *
 * The story is saved exactly as sent, except that it is never approved
 * here: `ownerApproved` starts false and only the approve route can set
 * it. Until then it cannot be public, whatever its visibility says.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = familyPostCreateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const value = parsed.value;

  try {
    await ensureFamilyPage();
    const last = await db.familyPost.findFirst({
      where: { pageId: FAMILY_PAGE_ID },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    // A story that is not approved counts as private for its pictures.
    const media = await syncMediaForRecord(db, {
      urls: [value.imageUrl, ...galleryUrls(value.gallery)],
      visibility: familyPostVisibility({ ...value, ownerApproved: false }),
    });
    const post = await db.familyPost.create({
      data: {
        pageId: FAMILY_PAGE_ID,
        title: value.title,
        body: value.body,
        imageUrl: rewritten(value.imageUrl, media.rewrites),
        imageAlt: value.imageAlt,
        imageFocus: value.imageFocus,
        imageCaption: value.imageCaption,
        category: value.category,
        tags: value.tags,
        gallery: rewrittenGallery(value.gallery, media.rewrites),
        status: value.status,
        visibility: value.visibility,
        visible: value.visible,
        ownerApproved: false,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
    await writeAudit(guard.session, "family.post.create", "FamilyPost", post.id, {
      title: post.title,
      status: post.status,
      visibility: post.visibility,
    });
    return ok(post, "Family story added.", { warnings: media.warnings }, 201);
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to add the family story.",
      [serverErrorId(e, "v1/admin/family/posts")],
      500,
    );
  }
}
