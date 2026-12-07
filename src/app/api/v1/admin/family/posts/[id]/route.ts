import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { familyPostUpdateData } from "@/lib/journal/admin";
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
 * PATCH /api/v1/admin/family/posts/[id] — change a family story.
 *
 * Only the keys the request sends are written. `ownerApproved` is not one
 * of them: approval is a separate act by the owner (see ./approve).
 */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = familyPostUpdateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const data = parsed.value;
  if (Object.keys(data).length === 0) return fail("Nothing to change.", ["empty"]);

  try {
    const existing = await db.familyPost.findUnique({ where: { id } });
    if (!existing) return fail("Family story not found.", ["not_found"], 404);

    const next = {
      status: typeof data.status === "string" ? data.status : existing.status,
      visibility: typeof data.visibility === "string" ? data.visibility : existing.visibility,
      ownerApproved: existing.ownerApproved,
    };
    const nextImage = data.imageUrl !== undefined ? (data.imageUrl as string | null) : existing.imageUrl;
    const nextGallery = data.gallery !== undefined ? (data.gallery as string) : existing.gallery;

    const media = await syncMediaForRecord(db, {
      urls: [nextImage, ...galleryUrls(nextGallery)],
      visibility: familyPostVisibility(next),
      exclude: (ref) => ref.kind === "familyPost" && ref.id === id,
    });
    const post = await db.familyPost.update({
      where: { id },
      data: {
        ...data,
        imageUrl: rewritten(nextImage, media.rewrites),
        gallery: rewrittenGallery(nextGallery, media.rewrites),
      },
    });
    await writeAudit(guard.session, "family.post.update", "FamilyPost", id, {
      status: post.status,
      visibility: post.visibility,
      ownerApproved: post.ownerApproved,
    });
    return ok(post, "Family story saved.", { warnings: media.warnings });
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to save the family story.",
      [serverErrorId(e, "v1/admin/family/posts/[id]")],
      500,
    );
  }
}

/** DELETE /api/v1/admin/family/posts/[id] — remove a family story. */
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    await db.familyPost.delete({ where: { id } });
    await writeAudit(guard.session, "family.post.delete", "FamilyPost", id);
    return ok({ id }, "Family story removed.");
  } catch (e) {
    return fail(
      "Failed to remove the family story.",
      [serverErrorId(e, "v1/admin/family/posts/[id]")],
      500,
    );
  }
}
