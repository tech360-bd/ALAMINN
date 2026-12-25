/**
 * GET /api/v1/higher-study/guidelines?country=<slug>
 * --------------------------------------------------------------------
 * Generates the destination Guidelines PDF for the selected country
 * from the HigherStudyCountry record (merged with the COUNTRIES_LIST
 * constants). Public, rate-limited download. Unknown slugs return 404;
 * missing fields are rendered as honest "not yet verified" guidance —
 * the PDF never invents tuition, deadlines or requirements.
 *
 * Imagery: only same-origin images stored under public/ are embedded.
 * External image URLs are never fetched server-side (SSRF guard); the
 * cover falls back to the branded band.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { COUNTRIES_MAP } from "@/lib/higher-study/constants";
import {
  buildGuidelineSections,
  guidelineFileName,
  type GuidelineCountryInput,
} from "@/lib/higher-study/guidelines";
import {
  renderGuidelinePdf,
  type GuidelinePdfImage,
} from "@/lib/higher-study/guideline-pdf";
import { jsonResponse, hashIp } from "@/lib/higher-study/api-helpers";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { HIGHER_STUDY_BASE_URL } from "@/lib/higher-study/seo";

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000, maxKeys: 5000 });

/** Read a same-origin image from public/, rejecting path escapes. */
async function readLocalImage(imageUrl?: string | null): Promise<GuidelinePdfImage | null> {
  if (!imageUrl || !imageUrl.startsWith("/")) return null;
  const clean = imageUrl.split(/[?#]/)[0];
  if (!/\.(jpe?g|png)$/i.test(clean)) return null;
  const publicDir = path.resolve(process.cwd(), "public");
  const filePath = path.resolve(publicDir, `.${clean}`);
  if (!filePath.startsWith(`${publicDir}${path.sep}`)) return null;
  try {
    const bytes = await readFile(filePath);
    if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) return null;
    const kind = clean.toLowerCase().endsWith(".png") ? "png" : "jpg";
    return { bytes: new Uint8Array(bytes), kind };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const key = hashIp(rateLimitKey(req), process.env.HIGHER_STUDY_REFERRAL_SECRET ?? "alaminn-hs");
  if (!limiter.consume(key).allowed) {
    return jsonResponse(false, "Too many guideline downloads. Please try again shortly.", null, {}, [], 429);
  }

  const slug = (req.nextUrl.searchParams.get("country") ?? "").trim().toLowerCase();
  const constant = COUNTRIES_MAP[slug];
  if (!constant) {
    return jsonResponse(false, "Unknown destination. Choose a country from the Course Finder.", null, {}, [], 404);
  }

  let row: GuidelineCountryInput = { slug: constant.slug, name: constant.name, region: constant.region };
  let image: GuidelinePdfImage | null = null;
  try {
    const dbRow = await db.higherStudyCountry.findUnique({ where: { slug } });
    if (dbRow) {
      row = {
        slug: dbRow.slug,
        name: dbRow.name,
        region: dbRow.region ?? constant.region,
        overview: dbRow.overview,
        educationSystem: dbRow.educationSystem,
        studyLevels: dbRow.studyLevels,
        popularSubjects: dbRow.popularSubjects,
        tuitionFeeRange: dbRow.tuitionFeeRange,
        livingCostRange: dbRow.livingCostRange,
        majorStudentCities: dbRow.majorStudentCities,
        admissionRequirements: dbRow.admissionRequirements,
        englishRequirements: dbRow.englishRequirements,
        availableIntakes: dbRow.availableIntakes,
        applicationDeadlines: dbRow.applicationDeadlines,
        scholarshipsAvailable: dbRow.scholarshipsAvailable,
        researchOpportunities: dbRow.researchOpportunities,
        requiredDocuments: dbRow.requiredDocuments,
        studentVisaOverview: dbRow.studentVisaOverview,
        officialSources: dbRow.officialSources,
        officialSourceUrl: dbRow.officialSourceUrl,
        lastVerifiedAt: dbRow.lastVerifiedAt,
      };
    }
    // Embed the destination photograph only when it is a local asset.
    image = await readLocalImage(dbRow?.imageUrl);
  } catch {
    image = null;
  }

  const sections = buildGuidelineSections(row, HIGHER_STUDY_BASE_URL);
  const pdf = await renderGuidelinePdf({
    country: row,
    sections,
    image,
    generatedFor: new Date().toISOString().slice(0, 10),
  });

  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${guidelineFileName(slug)}"`,
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
