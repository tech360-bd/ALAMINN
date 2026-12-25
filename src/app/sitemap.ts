import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { resolveSiteUrl } from "@/lib/site-url";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import {
  JOURNAL_SECTIONS,
  PUBLIC_ARTICLE_WHERE,
  PUBLIC_CASE_STUDY_WHERE,
  PUBLIC_CMS_WHERE,
} from "@/lib/journal/visibility";

/**
 * Sitemap for the public site.
 *
 * Static routes are listed first. Dynamic routes (universities, courses,
 * scholarships, articles, CMS entries, etc.) are fetched from the database and
 * listed after them. Routes that only redirect (/articles, /contact,
 * /expertise and the legacy /higher-study/{courses,universities,research,
 * resources} helpers) are not listed; their targets are.
 *
 * Hand-written routes carry no `lastModified`: nothing tracks when they last
 * changed, and stamping every request with the current time is a false
 * freshness signal. Database-backed routes use the row's own date.
 *
 * The /api/cron/sitemap-generate endpoint can be wired to ping search
 * engines after a rebuild.
 */
/**
 * Rendered on every request, never at build time: the owner publishes and
 * unpublishes from the admin console, so a sitemap frozen into the build
 * would keep listing records that are no longer public and miss the ones
 * that are.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = resolveSiteUrl();
  const now = new Date();

  // ─── Static routes (homepage + main sections) ──────────────────────────
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, changeFrequency: "weekly", priority: 1.0 },
    { url: `${siteUrl}/about`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${siteUrl}/insights`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/impact`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/projects`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/case-studies`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/journal`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/journal/life`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/journal/travel`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/journal/social`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/journal/research`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/work-with-me`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/media`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/community`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${siteUrl}/ecosystem`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/ecosystem/alo-education`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/ecosystem/alo-labs`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/ecosystem/tech360`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/alamin-ai`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/legal/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/legal/terms`, changeFrequency: "yearly", priority: 0.3 },
  ];

  // ─── Higher Study static routes (16 sections) ──────────────────────────
  const higherStudyRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/higher-study`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/higher-study/destinations`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/uk-universities`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/global-universities`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/course-finder`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/scholarships`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/subjects`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/phd-research`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/supervisors`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/study-resources`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/compare`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/higher-study/saved`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${siteUrl}/higher-study/eligibility-check`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/sop-builder`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/higher-study/proposal-builder`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/higher-study/application-guide`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/higher-study/book-consultation`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/intakes`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/higher-study/apply`, changeFrequency: "monthly", priority: 0.7 },
  ];

  // ─── English Learning static routes ────────────────────────────────────
  const englishLearningRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/english-learning`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/english-learning/courses`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/english-learning/tutors`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/english-learning/practice-tests`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/english-learning/resources`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/english-learning/eligibility-check`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/english-learning/book-consultation`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/english-learning/book-tutor`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/english-learning/apply`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/english-learning/progress`, changeFrequency: "daily", priority: 0.5 },
  ];

  // ─── Dynamic routes from database ──────────────────────────────────────
  // Each block is wrapped in try/catch so a DB failure doesn't break the
  // whole sitemap — static routes still get emitted.
  const dynamicRoutes: MetadataRoute.Sitemap = [];

  try {
    const [universities, courses, scholarships, supervisors, destinations, subjects, research, resources, articles, projects, caseStudies, intakes, cmsEntries, journalStories] = await Promise.all([
      db.higherStudyUniversity.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudyCourse.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudyScholarship.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudySupervisor.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudyCountry.findMany({ where: { status: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudySubject.findMany({ select: { slug: true, updatedAt: true } }).catch(() => []),
      // `/higher-study/research/[researchSlug]` is the research PROJECT page.
      // Research areas have no page of their own (they are a filter on
      // /higher-study/phd-research), so their slugs must not be listed here.
      db.higherStudyResearchProject.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudyResource.findMany({ where: { publicationStatus: "published" }, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.article.findMany({ where: { ...PUBLIC_ARTICLE_WHERE, journalSection: "" }, select: { slug: true, publishedAt: true } }).catch(() => []),
      db.project.findMany({ where: PUBLIC_PROJECT_WHERE, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.caseStudy.findMany({ where: PUBLIC_CASE_STUDY_WHERE, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.higherStudyIntake.findMany({ select: { slug: true, updatedAt: true } }).catch(() => []),
      db.cmsEntry.findMany({ where: PUBLIC_CMS_WHERE, select: { slug: true, updatedAt: true } }).catch(() => []),
      db.article.findMany({ where: { ...PUBLIC_ARTICLE_WHERE, journalSection: { in: [...JOURNAL_SECTIONS] } }, select: { slug: true, publishedAt: true } }).catch(() => []),
    ]);

    for (const u of universities) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/universities/${u.slug}`,
        lastModified: u.updatedAt ?? now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
    for (const c of courses) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/courses/${c.slug}`,
        lastModified: c.updatedAt ?? now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
    for (const s of scholarships) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/scholarships/${s.slug}`,
        lastModified: s.updatedAt ?? now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
    for (const sup of supervisors) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/supervisors/${sup.slug}`,
        lastModified: sup.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const d of destinations) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/destinations/${d.slug}`,
        lastModified: d.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.7,
      });
    }
    for (const sub of subjects) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/subjects/${sub.slug}`,
        lastModified: sub.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const r of research) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/research/${r.slug}`,
        lastModified: r.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const res of resources) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/resources/${res.slug}`,
        lastModified: res.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const a of articles) {
      dynamicRoutes.push({
        url: `${siteUrl}/articles/${a.slug}`,
        lastModified: a.publishedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const story of journalStories) {
      dynamicRoutes.push({
        url: `${siteUrl}/journal/${story.slug}`,
        lastModified: story.publishedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const p of projects) {
      dynamicRoutes.push({
        url: `${siteUrl}/projects/${p.slug}`,
        lastModified: p.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const cs of caseStudies) {
      dynamicRoutes.push({
        url: `${siteUrl}/case-studies/${cs.slug}`,
        lastModified: cs.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
    for (const i of intakes) {
      dynamicRoutes.push({
        url: `${siteUrl}/higher-study/intakes/${i.slug}`,
        lastModified: i.updatedAt ?? now,
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
    for (const c of cmsEntries) {
      dynamicRoutes.push({
        url: `${siteUrl}/content/${c.slug}`,
        lastModified: c.updatedAt ?? now,
        changeFrequency: "monthly",
        priority: 0.5,
      });
    }
  } catch {
    // DB unavailable — return static routes only (still better than 1 entry)
  }

  return [
    ...staticRoutes,
    ...higherStudyRoutes,
    ...englishLearningRoutes,
    ...dynamicRoutes,
  ];
}
