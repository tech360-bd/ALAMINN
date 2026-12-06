import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import {
  FAMILY_LIMITS,
  FAMILY_PAGE_ID,
  cleanImageUrl,
  cleanText,
  ensureFamilyPage,
} from "@/lib/family/content";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/family/posts — add an update. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "family.update");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const b = body as Record<string, unknown>;

  const title = cleanText(b.title, FAMILY_LIMITS.title);
  if (!title) return fail("A title is required.", ["title"]);
  const text = b.body == null ? "" : cleanText(b.body, FAMILY_LIMITS.body);
  if (text === null) return fail("The text is too long.", ["body"]);
  const imageUrl = cleanImageUrl(b.imageUrl);
  if (imageUrl === undefined) return fail("The picture address is not allowed.", ["imageUrl"]);
  const imageAlt = b.imageAlt == null ? "" : cleanText(b.imageAlt, FAMILY_LIMITS.alt);
  if (imageAlt === null) return fail("The picture description is too long.", ["imageAlt"]);

  try {
    await ensureFamilyPage();
    const last = await db.familyPost.findFirst({
      where: { pageId: FAMILY_PAGE_ID },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const post = await db.familyPost.create({
      data: {
        pageId: FAMILY_PAGE_ID,
        title,
        body: text,
        imageUrl,
        imageAlt,
        sortOrder: (last?.sortOrder ?? -1) + 1,
        visible: b.visible !== false,
      },
    });
    await writeAudit(guard.session, "family.post.create", "FamilyPost", post.id, { title });
    return ok(post, "Update added.", {}, 201);
  } catch (e) {
    return fail(
      "Failed to add the update.",
      [serverErrorId(e, "v1/admin/family/posts")],
      500,
    );
  }
}
