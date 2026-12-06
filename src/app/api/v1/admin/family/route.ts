import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { MediaConflictError, rewritten, syncMediaForRecord } from "@/lib/journal/media";
import {
  FAMILY_DEFAULTS,
  FAMILY_LIMITS,
  FAMILY_PAGE_ID,
  cleanImageUrl,
  cleanText,
} from "@/lib/family/content";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/family — the page, its members and its updates.
 * The editor shows every member and update, visible or not.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "family.view");
  if (guard.denied) return guard.response;
  try {
    const page = await db.familyPage.findUnique({
      where: { id: FAMILY_PAGE_ID },
      include: {
        members: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        posts: { orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] },
      },
    });
    return ok(
      page ?? { id: FAMILY_PAGE_ID, ...FAMILY_DEFAULTS, updatedAt: null },
      "Family page loaded.",
    );
  } catch (e) {
    return fail(
      "Failed to load the family page.",
      [serverErrorId(e, "v1/admin/family")],
      500,
    );
  }
}

/** PUT /api/v1/admin/family — save the page text, picture and settings. */
export async function PUT(req: NextRequest) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const b = body as Record<string, unknown>;

  const title = cleanText(b.title, FAMILY_LIMITS.title);
  if (!title) return fail("A title is required.", ["title"]);
  const subtitle = b.subtitle == null ? "" : cleanText(b.subtitle, FAMILY_LIMITS.subtitle);
  if (subtitle === null) return fail("The subtitle is too long.", ["subtitle"]);
  const intro = b.intro == null ? "" : cleanText(b.intro, FAMILY_LIMITS.intro);
  if (intro === null) return fail("The introduction is too long.", ["intro"]);
  const heroImage = cleanImageUrl(b.heroImage);
  if (heroImage === undefined) {
    return fail("The picture address is not allowed.", ["heroImage"]);
  }
  const heroAlt = b.heroAlt == null ? "" : cleanText(b.heroAlt, FAMILY_LIMITS.alt);
  if (heroAlt === null) return fail("The picture description is too long.", ["heroAlt"]);
  const visibility = b.visibility === "hidden" ? "hidden" : "public";
  const noIndex = b.noIndex !== false;

  try {
    // The page's pictures follow the page: public while the page is shown,
    // private while it is hidden. Members are part of the page, so their
    // pictures are moved with it.
    const members = await db.familyMember.findMany({
      where: { pageId: FAMILY_PAGE_ID },
      select: { id: true, photoUrl: true },
    });
    const memberIds = new Set(members.map((member) => member.id));
    const media = await syncMediaForRecord(db, {
      urls: [heroImage, ...members.map((member) => member.photoUrl)],
      visibility: visibility === "hidden" ? "private" : "public",
      exclude: (ref) =>
        ref.kind === "familyPage" || (ref.kind === "familyMember" && memberIds.has(ref.id)),
    });
    const data = {
      title,
      subtitle,
      intro,
      heroImage: rewritten(heroImage, media.rewrites),
      heroAlt,
      visibility,
      noIndex,
    };
    const page = await db.familyPage.upsert({
      where: { id: FAMILY_PAGE_ID },
      create: { id: FAMILY_PAGE_ID, ...data },
      update: data,
    });
    await writeAudit(guard.session, "family.page.update", "FamilyPage", page.id, {
      visibility,
      noIndex,
    });
    return ok(page, "Family page saved.", { warnings: media.warnings });
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail(
      "Failed to save the family page.",
      [serverErrorId(e, "v1/admin/family")],
      500,
    );
  }
}
