import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import {
  FAMILY_LIMITS,
  cleanImageUrl,
  cleanText,
} from "@/lib/family/content";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/admin/family/posts/[id] — change an update. */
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

  if (b.title !== undefined) {
    const title = cleanText(b.title, FAMILY_LIMITS.title);
    if (!title) return fail("A title is required.", ["title"]);
    data.title = title;
  }
  if (b.body !== undefined) {
    const text = cleanText(b.body, FAMILY_LIMITS.body);
    if (text === null) return fail("The text is too long.", ["body"]);
    data.body = text;
  }
  if (b.imageUrl !== undefined) {
    const imageUrl = cleanImageUrl(b.imageUrl);
    if (imageUrl === undefined) return fail("The picture address is not allowed.", ["imageUrl"]);
    data.imageUrl = imageUrl;
  }
  if (b.imageAlt !== undefined) {
    const imageAlt = b.imageAlt === null ? "" : cleanText(b.imageAlt, FAMILY_LIMITS.alt);
    if (imageAlt === null) return fail("The picture description is too long.", ["imageAlt"]);
    data.imageAlt = imageAlt;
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
    const post = await db.familyPost.update({ where: { id }, data });
    await writeAudit(guard.session, "family.post.update", "FamilyPost", id);
    return ok(post, "Update saved.");
  } catch (e) {
    return fail(
      "Failed to save the update.",
      [serverErrorId(e, "v1/admin/family/posts/[id]")],
      500,
    );
  }
}

/** DELETE /api/v1/admin/family/posts/[id] — remove an update. */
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
    return ok({ id }, "Update removed.");
  } catch (e) {
    return fail(
      "Failed to remove the update.",
      [serverErrorId(e, "v1/admin/family/posts/[id]")],
      500,
    );
  }
}
