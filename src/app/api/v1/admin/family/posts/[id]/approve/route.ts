import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import {
  MediaConflictError,
  familyPostVisibility,
  galleryUrls,
  rewritten,
  rewrittenGallery,
  syncMediaForRecord,
} from "@/lib/journal/media";

export const dynamic = "force-dynamic";

/** Only these roles may approve a family story for publication. */
const APPROVER_ROLES = new Set(["OWNER", "SUPER_ADMIN"]);

/**
 * POST /api/v1/admin/family/posts/[id]/approve — the owner's explicit
 * approval (or withdrawal of approval) of a family story.
 *
 * A family story is never public without this act: saving a story, giving
 * it a source address or setting its visibility to Public does not publish
 * it. Approval is recorded with who gave it and when.
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  if (!APPROVER_ROLES.has(guard.session.role)) {
    return fail("Only the owner or a super admin can approve a family story.", ["forbidden"], 403);
  }
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const approved = (body as Record<string, unknown>).approved !== false;

  try {
    const existing = await db.familyPost.findUnique({ where: { id } });
    if (!existing) return fail("Family story not found.", ["not_found"], 404);

    const next = {
      status: existing.status,
      visibility: existing.visibility,
      ownerApproved: approved,
    };
    // Approving a story that is already set to Public or Unlisted makes it
    // reachable, so its pictures move to the public folder; withdrawing
    // approval moves them back.
    const media = await syncMediaForRecord(db, {
      urls: [existing.imageUrl, ...galleryUrls(existing.gallery)],
      visibility: familyPostVisibility(next),
      exclude: (ref) => ref.kind === "familyPost" && ref.id === id,
    });
    const post = await db.familyPost.update({
      where: { id },
      data: {
        ownerApproved: approved,
        approvedAt: approved ? new Date() : null,
        approvedBy: approved ? guard.session.email : null,
        imageUrl: rewritten(existing.imageUrl, media.rewrites),
        gallery: rewrittenGallery(existing.gallery, media.rewrites),
      },
    });
    await writeAudit(
      guard.session,
      approved ? "family.post.approve" : "family.post.unapprove",
      "FamilyPost",
      id,
      { status: post.status, visibility: post.visibility },
    );
    return ok(
      post,
      approved ? "Family story approved." : "Approval withdrawn.",
      { warnings: media.warnings },
    );
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to change the approval.",
      [serverErrorId(e, "v1/admin/family/posts/[id]/approve")],
      500,
    );
  }
}
