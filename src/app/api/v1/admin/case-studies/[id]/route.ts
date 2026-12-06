import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { caseStudyUpdateData } from "@/lib/journal/admin";
import {
  MediaConflictError,
  editorialVisibility,
  rewritten,
  syncMediaForRecord,
} from "@/lib/journal/media";

export const dynamic = "force-dynamic";

interface RouteCtx { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "case_studies.view");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const item = await db.caseStudy.findUnique({ where: { id } });
  if (!item) return fail("Case study not found.", ["not_found"], 404);
  return ok(item);
}

/**
 * PUT /api/v1/admin/case-studies/[id] — save a case study. Only the keys
 * the request sends are written, so saving a draft never changes the
 * status or the visibility.
 */
export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "case_studies.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const existing = await db.caseStudy.findUnique({ where: { id } });
  if (!existing) return fail("Case study not found.", ["not_found"], 404);

  const parsed = caseStudyUpdateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const data = parsed.value;

  const nextStatus = typeof data.status === "string" ? data.status : existing.status;
  const nextVisibility = typeof data.visibility === "string" ? data.visibility : existing.visibility;
  const nextCover = data.coverImage !== undefined ? (data.coverImage as string | null) : existing.coverImage;

  try {
    const media = await syncMediaForRecord(db, {
      urls: [nextCover],
      visibility: editorialVisibility(nextStatus, nextVisibility),
      exclude: (ref) => ref.kind === "caseStudy" && ref.id === id,
    });
    const updated = await db.caseStudy.update({
      where: { id },
      data: { ...data, coverImage: rewritten(nextCover, media.rewrites) },
    });
    await writeAudit(
      guard.session,
      nextStatus === "published" && existing.status !== "published"
        ? "case_study.publish"
        : "case_study.update",
      "CaseStudy",
      id,
      { status: updated.status, visibility: updated.visibility },
    );
    return ok(updated, "Case study updated.", { warnings: media.warnings });
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail("Failed to update case study.", [serverErrorId(e, "v1/admin/case-studies/[id]")], 500);
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "case_studies.delete");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    await db.caseStudy.delete({ where: { id } });
    await writeAudit(guard.session, "case_study.delete", "CaseStudy", id);
    return NextResponse.json({ success: true, message: "Case study deleted.", data: null, meta: {}, errors: [] });
  } catch (e) {
    return fail("Failed to delete case study.", [serverErrorId(e, "v1/admin/case-studies/[id]")], 500);
  }
}
