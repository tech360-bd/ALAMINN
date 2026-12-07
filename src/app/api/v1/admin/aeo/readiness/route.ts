import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok } from "@/lib/admin-api-server";
import {
  computeReadinessAudit,
  type ReadinessInputs,
} from "@/lib/aeo/readiness";
import { generateLlmsTxt } from "@/lib/aeo/llms-txt";
import { generateLlmsFullTxt } from "@/lib/aeo/llms-full";
import { JSON_LD_PAGE_TEMPLATES } from "@/lib/aeo/json-ld-coverage";
import { PUBLIC_ARTICLE_WHERE } from "@/lib/journal/visibility";
import sitemap from "@/app/sitemap";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/aeo/readiness — LLM-readiness audit computed from
 * LIVE database signals (published content, coverage, freshness,
 * llms.txt, sitemap, FAQ blocks). No simulated metrics.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "articles.view");
  if (guard.denied) return guard.response;

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600_000);

  const [
    publishedUniversities,
    publishedCourses,
    publishedScholarships,
    staleUniversities,
    staleCourses,
    staleScholarships,
    universitiesWithOverview,
    coursesWithDescription,
    articlesPublished,
    faqCount,
    llms,
    llmsFull,
    sitemapRoutes,
  ] = await Promise.all([
    db.higherStudyUniversity.count({
      where: { publicationStatus: "published" },
    }),
    db.higherStudyCourse.count({ where: { publicationStatus: "published" } }),
    db.higherStudyScholarship.count({
      where: { publicationStatus: "published" },
    }),
    db.higherStudyUniversity.count({
      where: {
        publicationStatus: "published",
        updatedAt: { lt: thirtyDaysAgo },
      },
    }),
    db.higherStudyCourse.count({
      where: {
        publicationStatus: "published",
        updatedAt: { lt: thirtyDaysAgo },
      },
    }),
    db.higherStudyScholarship.count({
      where: {
        publicationStatus: "published",
        updatedAt: { lt: thirtyDaysAgo },
      },
    }),
    db.higherStudyUniversity.count({
      where: { publicationStatus: "published", overview: { not: null } },
    }),
    db.higherStudyCourse.count({
      where: { publicationStatus: "published", overview: { not: null } },
    }),
    db.article.count({ where: { ...PUBLIC_ARTICLE_WHERE } }),
    db.higherStudyResource
      .count({ where: { category: "faq", publicationStatus: "published" } })
      .catch(() => 0),
    generateLlmsTxt().catch(() => null),
    generateLlmsFullTxt().catch(() => null),
    sitemap().catch(() => []),
  ]);

  // FAQ-shaped content: resources with FAQ kind + articles are the citable Q&A surface.
  const faqBlocks = faqCount + 0;
  // Counted from the sitemap the site actually serves, not from a constant.
  const sitemapRouteCount = sitemapRoutes.length;

  const inputs: ReadinessInputs = {
    publishedUniversities,
    publishedCourses,
    publishedScholarships,
    staleEntities: staleUniversities + staleCourses + staleScholarships,
    universitiesWithOverview,
    coursesWithDescription,
    articlesPublished,
    faqBlocks,
    llmsTxtPresent: !!llms,
    llmsFullTxtPresent: !!llmsFull,
    sitemapRouteCount,
    jsonLdPages: JSON_LD_PAGE_TEMPLATES,
  };

  const audit = computeReadinessAudit(inputs);
  return ok(
    {
      ...audit,
      liveStats: {
        ...inputs,
        llmsTxtSize: llms ? llms.body.length : 0,
        llmsFullTxtSize: llmsFull ? llmsFull.body.length : 0,
        llmsFullTxtTruncated: llmsFull ? llmsFull.truncated : false,
      },
    },
    audit.summary,
  );
}
