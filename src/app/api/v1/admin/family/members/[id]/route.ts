import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { MediaConflictError, rewritten, syncMediaForRecord } from "@/lib/journal/media";
import {
  FAMILY_LIMITS,
  cleanImageUrl,
  cleanText,
} from "@/lib/family/content";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/admin/family/members/[id] — change a family member. */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const b = body as Record<string, unknown>;
  const data: Record<string, unknown> = {};

  if (b.name !== undefined) {
    const name = cleanText(b.name, FAMILY_LIMITS.name);
    if (!name) return fail("A name is required.", ["name"]);
    data.name = name;
  }
  if (b.relation !== undefined) {
    const relation = cleanText(b.relation, FAMILY_LIMITS.relation);
    if (relation === null) return fail("The relation is too long.", ["relation"]);
    data.relation = relation;
  }
  if (b.note !== undefined) {
    const note = cleanText(b.note, FAMILY_LIMITS.note);
    if (note === null) return fail("The note is too long.", ["note"]);
    data.note = note;
  }
  if (b.photoUrl !== undefined) {
    const photoUrl = cleanImageUrl(b.photoUrl);
    if (photoUrl === undefined) return fail("The picture address is not allowed.", ["photoUrl"]);
    data.photoUrl = photoUrl;
  }
  if (b.photoAlt !== undefined) {
    const photoAlt = b.photoAlt === null ? "" : cleanText(b.photoAlt, FAMILY_LIMITS.alt);
    if (photoAlt === null) return fail("The picture description is too long.", ["photoAlt"]);
    data.photoAlt = photoAlt;
  }
  if (b.sortOrder !== undefined) {
    const sortOrder = Number(b.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      return fail("The order must be a whole number.", ["sortOrder"]);
    }
    data.sortOrder = sortOrder;
  }
  if (b.visible !== undefined) data.visible = b.visible !== false;

  if (Object.keys(data).length === 0) return fail("Nothing to change.", ["empty"]);

  try {
    const current = await db.familyMember.findUnique({
      where: { id },
      select: { photoUrl: true, page: { select: { visibility: true } } },
    });
    if (!current) return fail("Family member not found.", ["not_found"], 404);
    const nextPhoto = data.photoUrl !== undefined ? (data.photoUrl as string | null) : current.photoUrl;
    // A member's picture follows the page: public while it is shown.
    const media = await syncMediaForRecord(db, {
      urls: [nextPhoto],
      visibility: current.page.visibility === "hidden" ? "private" : "public",
      exclude: (ref) => ref.kind === "familyMember" && ref.id === id,
    });
    const member = await db.familyMember.update({
      where: { id },
      data: { ...data, photoUrl: rewritten(nextPhoto, media.rewrites) },
    });
    await writeAudit(guard.session, "family.member.update", "FamilyMember", id);
    return ok(member, "Family member saved.", { warnings: media.warnings });
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to save the family member.",
      [serverErrorId(e, "v1/admin/family/members/[id]")],
      500,
    );
  }
}

/** DELETE /api/v1/admin/family/members/[id] — remove a family member. */
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    await db.familyMember.delete({ where: { id } });
    await writeAudit(guard.session, "family.member.delete", "FamilyMember", id);
    return ok({ id }, "Family member removed.");
  } catch (e) {
    return fail(
      "Failed to remove the family member.",
      [serverErrorId(e, "v1/admin/family/members/[id]")],
      500,
    );
  }
}
