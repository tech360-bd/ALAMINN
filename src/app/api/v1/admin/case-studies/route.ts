import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, pagination, searchWhere, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { caseStudyCreateData } from "@/lib/journal/admin";
import {
  MediaConflictError,
  editorialVisibility,
  rewritten,
  syncMediaForRecord,
} from "@/lib/journal/media";
import { VISIBILITIES } from "@/lib/journal/visibility";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/case-studies — every case study, for the editor.
 * Optional filters: `status`, `visibility`, `category` and `q`.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "case_studies.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || null;
  const category = url.searchParams.get("category");
  const status = url.searchParams.get("status");
  const visibility = url.searchParams.get("visibility");
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...searchWhere(q, ["title", "slug"]),
    ...(category && category !== "all" ? { category } : {}),
    ...(status && status !== "all" ? { status } : {}),
    ...(visibility && visibility !== "all" && (VISIBILITIES as readonly string[]).includes(visibility)
      ? { visibility }
      : {}),
  };
  const [items, total] = await Promise.all([
    db.caseStudy.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    db.caseStudy.count({ where }),
  ]);
  return ok(items, "Case studies loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}

/**
 * POST /api/v1/admin/case-studies — create a case study.
 * Without an explicit status and visibility it is a private draft.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "case_studies.create");
  if (guard.denied) return guard.response;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = caseStudyCreateData(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.message, [parsed.field]);
  const { cover, ...value } = parsed.value;
  try {
    const media = await syncMediaForRecord(db, {
      urls: [cover.url],
      visibility: editorialVisibility(value.status, value.visibility),
    });
    const caseStudy = await db.caseStudy.create({
      data: {
        ...value,
        coverImage: rewritten(cover.url, media.rewrites),
        coverAlt: cover.alt,
        coverFocus: cover.focus,
        coverCaption: cover.caption,
        coverRatio: cover.ratio,
      },
    });
    await writeAudit(guard.session, "case_study.create", "CaseStudy", caseStudy.id, {
      slug: caseStudy.slug,
      status: caseStudy.status,
      visibility: caseStudy.visibility,
    });
    return ok(caseStudy, "Case study created.", { warnings: media.warnings }, 201);
  } catch (e) {
    if (e instanceof MediaConflictError) return fail(e.message, ["media_conflict"], 409);
    return fail("Failed to create case study.", [serverErrorId(e, "v1/admin/case-studies")], 500);
  }
}
