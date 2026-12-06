import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { MediaConflictError, rewritten, syncMediaForRecord } from "@/lib/journal/media";
import {
  FAMILY_LIMITS,
  FAMILY_PAGE_ID,
  cleanImageUrl,
  cleanText,
  ensureFamilyPage,
} from "@/lib/family/content";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/family/members — add a family member. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const b = body as Record<string, unknown>;

  const name = cleanText(b.name, FAMILY_LIMITS.name);
  if (!name) return fail("A name is required.", ["name"]);
  const relation = b.relation == null ? "" : cleanText(b.relation, FAMILY_LIMITS.relation);
  if (relation === null) return fail("The relation is too long.", ["relation"]);
  const note = b.note == null ? "" : cleanText(b.note, FAMILY_LIMITS.note);
  if (note === null) return fail("The note is too long.", ["note"]);
  const photoUrl = cleanImageUrl(b.photoUrl);
  if (photoUrl === undefined) return fail("The picture address is not allowed.", ["photoUrl"]);
  const photoAlt = b.photoAlt == null ? "" : cleanText(b.photoAlt, FAMILY_LIMITS.alt);
  if (photoAlt === null) return fail("The picture description is too long.", ["photoAlt"]);

  try {
    await ensureFamilyPage();
    const page = await db.familyPage.findUnique({
      where: { id: FAMILY_PAGE_ID },
      select: { visibility: true },
    });
    // A member's picture follows the page: public while it is shown.
    const media = await syncMediaForRecord(db, {
      urls: [photoUrl],
      visibility: page?.visibility === "hidden" ? "private" : "public",
    });
    const last = await db.familyMember.findFirst({
      where: { pageId: FAMILY_PAGE_ID },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const member = await db.familyMember.create({
      data: {
        pageId: FAMILY_PAGE_ID,
        name,
        relation,
        note,
        photoUrl: rewritten(photoUrl, media.rewrites),
        photoAlt,
        sortOrder: (last?.sortOrder ?? -1) + 1,
        visible: b.visible !== false,
      },
    });
    await writeAudit(guard.session, "family.member.create", "FamilyMember", member.id, {
      name,
    });
    return ok(member, "Family member added.", { warnings: media.warnings }, 201);
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to add the family member.",
      [serverErrorId(e, "v1/admin/family/members")],
      500,
    );
  }
}
