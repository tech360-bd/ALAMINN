/**
 * llms-full.txt — the site's public content in one plain-text file.
 * -------------------------------------------------------------------
 * Companion to /llms.txt: that file is an index of links, this one carries
 * the text itself so an answer engine can read the site without crawling
 * every page. It is built from the same public database rows as the pages —
 * published articles, case studies, public projects and the published
 * Higher Study and English Learning catalog. Nothing here is generated,
 * summarised or invented.
 *
 * Only fields the public pages render are written. Reviewer identities
 * (`lastVerifiedBy`) and contact details are never included.
 *
 * The file has a hard size budget. When the content does not fit, the
 * remaining entries are left out and the file states exactly what was
 * omitted and where the complete listing lives.
 */

import { db } from "@/lib/db";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import { PUBLIC_ARTICLE_WHERE, PUBLIC_CASE_STUDY_WHERE } from "@/lib/journal/visibility";
import { PROFILE } from "@/lib/site-data";
import {
  LLMS_CORE_LINKS,
  LLMS_OPTIONAL_LINKS,
  LLMS_TXT_SUMMARY,
  collectLlmsStats,
  getSiteUrl,
  type LlmsSectionStats,
} from "./llms-txt";

/** Hard size budget for the whole file, in characters. */
export const LLMS_FULL_MAX_CHARS = 500_000;
/** Most rows read per section. */
export const LLMS_FULL_SECTION_LIMIT = 2_000;
/** Longest single-line field written for a catalog entry. */
export const LLMS_FULL_FIELD_CHARS = 1_200;

export interface LlmsFullSection {
  title: string;
  /** Site-relative page that lists the whole section. */
  indexPath: string;
  /** Finished markdown blocks, in display order. */
  entries: string[];
}

export interface LlmsFullResult {
  body: string;
  stats: LlmsSectionStats;
  /** Entries written per section title. */
  written: Record<string, number>;
  /** Entries left out per section title because of the budget. */
  omitted: Record<string, number>;
  truncated: boolean;
}

export interface LlmsFullOptions {
  siteUrl?: string;
  maxChars?: number;
  generatedAt?: Date;
}

type FieldValue = string | number | boolean | null | undefined;

function oneLine(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function block(value: string | null | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function clip(value: string, max = LLMS_FULL_FIELD_CHARS): string {
  return value.length > max
    ? `${value.slice(0, max).trimEnd()} …[truncated]`
    : value;
}

function field(label: string, value: FieldValue): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? `- ${label}: yes` : null;
  if (typeof value === "number") return `- ${label}: ${value}`;
  const text = clip(oneLine(value));
  return text ? `- ${label}: ${text}` : null;
}

function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function entry(
  siteUrl: string,
  title: string,
  path: string,
  fields: (string | null)[],
  text?: string | null,
  /** Cap for the body text; long-form content (articles, case studies) passes none. */
  textLimit?: number,
): string {
  const lines = [
    `### ${oneLine(title) || "Untitled"}`,
    `${siteUrl}${path}`,
    ...fields.filter((line): line is string => Boolean(line)),
  ];
  const body = block(text);
  if (body) lines.push("", textLimit ? clip(body, textLimit) : body);
  return lines.join("\n");
}

function siteEntry(): string {
  return [
    `### ${PROFILE.name}`,
    PROFILE.positioning,
    "",
    PROFILE.promise,
    "",
    PROFILE.supporting,
    "",
    `- Location: ${PROFILE.location}`,
    `- Languages: ${PROFILE.languages.join(", ")}`,
  ].join("\n");
}

function linksEntry(siteUrl: string): string {
  const line = (link: { label: string; path: string; note: string }) =>
    `- [${link.label}](${siteUrl}${link.path}): ${link.note}`;
  return [
    "### Core pages",
    ...[...LLMS_CORE_LINKS, ...LLMS_OPTIONAL_LINKS].map(line),
  ].join("\n");
}

async function buildSections(siteUrl: string): Promise<LlmsFullSection[]> {
  const limit = LLMS_FULL_SECTION_LIMIT;
  const [
    articles,
    caseStudies,
    projects,
    resources,
    universities,
    courses,
    scholarships,
    researchAreas,
    supervisors,
    englishCourses,
  ] = await Promise.all([
    db.article.findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: "" },
      orderBy: { publishedAt: "desc" },
      take: limit,
      select: {
        slug: true,
        title: true,
        summary: true,
        body: true,
        category: true,
        tags: true,
        author: true,
        publishedAt: true,
      },
    }),
    db.caseStudy.findMany({
      where: PUBLIC_CASE_STUDY_WHERE,
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        slug: true,
        title: true,
        category: true,
        context: true,
        challenge: true,
        role: true,
        intervention: true,
        systemBuilt: true,
        outcome: true,
        evidenceStatus: true,
      },
    }),
    db.project.findMany({
      where: PUBLIC_PROJECT_WHERE,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        slug: true,
        name: true,
        subtitle: true,
        category: true,
        shortDescription: true,
        fullDescription: true,
        technologies: true,
        outcomes: true,
        evidenceStatus: true,
      },
    }),
    db.higherStudyResource.findMany({
      where: { publicationStatus: "published" },
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        slug: true,
        title: true,
        category: true,
        summary: true,
        content: true,
        author: true,
        publishedAt: true,
        officialSourceUrl: true,
        verificationStatus: true,
      },
    }),
    db.higherStudyUniversity.findMany({
      where: { publicationStatus: "published" },
      orderBy: { officialName: "asc" },
      take: limit,
      select: {
        slug: true,
        officialName: true,
        overview: true,
        institutionType: true,
        establishedYear: true,
        studyLevels: true,
        tuitionFeeRange: true,
        ieltsRequirement: true,
        pteRequirement: true,
        toeflRequirement: true,
        duolingoRequirement: true,
        englishWaiverPolicy: true,
        applicationDeadlines: true,
        officialWebsite: true,
        officialSourceUrl: true,
        verificationStatus: true,
        country: { select: { name: true } },
        city: { select: { name: true } },
      },
    }),
    db.higherStudyCourse.findMany({
      where: { publicationStatus: "published" },
      orderBy: { title: "asc" },
      take: limit,
      select: {
        slug: true,
        title: true,
        studyLevel: true,
        qualification: true,
        duration: true,
        studyMode: true,
        tuitionFee: true,
        tuitionCurrency: true,
        overview: true,
        englishRequirements: true,
        academicEntryRequirements: true,
        applicationDeadline: true,
        officialSourceUrl: true,
        verificationStatus: true,
        university: { select: { officialName: true } },
      },
    }),
    db.higherStudyScholarship.findMany({
      where: { publicationStatus: "published" },
      orderBy: { name: "asc" },
      take: limit,
      select: {
        slug: true,
        name: true,
        provider: true,
        fundingType: true,
        fundingAmount: true,
        tuitionCoverage: true,
        livingCostCoverage: true,
        eligibleStudyLevels: true,
        eligibleNationalities: true,
        eligibilityCriteria: true,
        deadline: true,
        applicationProcess: true,
        officialSourceUrl: true,
        verificationStatus: true,
        university: { select: { officialName: true } },
        country: { select: { name: true } },
      },
    }),
    db.higherStudyResearchArea.findMany({
      orderBy: { name: "asc" },
      take: limit,
      select: { slug: true, name: true, description: true },
    }),
    db.higherStudySupervisor.findMany({
      where: { publicationStatus: "published" },
      orderBy: { name: "asc" },
      take: limit,
      select: {
        slug: true,
        name: true,
        academicTitle: true,
        department: true,
        researchInterests: true,
        acceptingStudents: true,
        publicProfileUrl: true,
        applicationGuidance: true,
        verificationStatus: true,
        university: { select: { officialName: true } },
        researchArea: { select: { name: true } },
      },
    }),
    db.englishLearningCourse.findMany({
      where: { isPublished: true, publicationStatus: "published" },
      orderBy: { title: "asc" },
      take: limit,
      select: {
        slug: true,
        title: true,
        summary: true,
        description: true,
        level: true,
        durationWeeks: true,
        hoursPerWeek: true,
        priceUsd: true,
        currency: true,
        verificationStatus: true,
      },
    }),
  ]);

  return [
    { title: "Site", indexPath: "/about", entries: [siteEntry()] },
    {
      title: "Articles",
      indexPath: "/insights",
      entries: articles.map((a) =>
        entry(
          siteUrl,
          a.title,
          `/articles/${encodeURIComponent(a.slug)}`,
          [
            field("Published", isoDate(a.publishedAt)),
            field("Author", a.author),
            field("Category", a.category),
            field("Tags", a.tags),
            field("Summary", a.summary),
          ],
          a.body,
        ),
      ),
    },
    {
      title: "Case studies",
      indexPath: "/case-studies",
      entries: caseStudies.map((c) =>
        entry(
          siteUrl,
          c.title,
          `/case-studies/${encodeURIComponent(c.slug)}`,
          [
            field("Category", c.category),
            field("Evidence status", c.evidenceStatus),
          ],
          [
            ["Context", c.context],
            ["Challenge", c.challenge],
            ["Role", c.role],
            ["Intervention", c.intervention],
            ["System built", c.systemBuilt],
            ["Outcome", c.outcome],
          ]
            .map(([label, value]) =>
              block(value) ? `#### ${label}\n${block(value)}` : null,
            )
            .filter((part): part is string => Boolean(part))
            .join("\n\n"),
        ),
      ),
    },
    {
      title: "Projects",
      indexPath: "/projects",
      entries: projects.map((p) =>
        entry(
          siteUrl,
          p.name,
          `/projects/${encodeURIComponent(p.slug)}`,
          [
            field("Subtitle", p.subtitle),
            field("Category", p.category),
            field("Technologies", p.technologies),
            field("Evidence status", p.evidenceStatus),
            field("Summary", p.shortDescription),
            field("Outcomes", p.outcomes),
          ],
          p.fullDescription,
        ),
      ),
    },
    {
      title: "Higher Study resources",
      indexPath: "/higher-study/study-resources",
      entries: resources.map((r) =>
        entry(
          siteUrl,
          r.title,
          `/higher-study/resources/${encodeURIComponent(r.slug)}`,
          [
            field("Category", r.category),
            field("Author", r.author),
            field("Published", isoDate(r.publishedAt)),
            field("Verification", r.verificationStatus),
            field("Official source", r.officialSourceUrl),
            field("Summary", r.summary),
          ],
          r.content,
        ),
      ),
    },
    {
      title: "Universities",
      indexPath: "/higher-study/global-universities",
      entries: universities.map((u) =>
        entry(
          siteUrl,
          u.officialName,
          `/higher-study/universities/${encodeURIComponent(u.slug)}`,
          [
            field("Country", u.country?.name),
            field("City", u.city?.name),
            field("Type", u.institutionType),
            field("Established", u.establishedYear),
            field("Study levels", u.studyLevels),
            field("Tuition", u.tuitionFeeRange),
            field("IELTS", u.ieltsRequirement),
            field("PTE", u.pteRequirement),
            field("TOEFL", u.toeflRequirement),
            field("Duolingo", u.duolingoRequirement),
            field("English waiver policy", u.englishWaiverPolicy),
            field("Application deadlines", u.applicationDeadlines),
            field("Official website", u.officialWebsite),
            field("Official source", u.officialSourceUrl),
            field("Verification", u.verificationStatus),
          ],
          u.overview,
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    {
      title: "Courses",
      indexPath: "/higher-study/course-finder",
      entries: courses.map((c) =>
        entry(
          siteUrl,
          c.title,
          `/higher-study/courses/${encodeURIComponent(c.slug)}`,
          [
            field("University", c.university?.officialName),
            field("Level", c.studyLevel),
            field("Qualification", c.qualification),
            field("Duration", c.duration),
            field("Study mode", c.studyMode),
            field(
              "Tuition",
              c.tuitionFee === null
                ? null
                : `${c.tuitionFee} ${c.tuitionCurrency}`,
            ),
            field("English requirements", c.englishRequirements),
            field("Academic requirements", c.academicEntryRequirements),
            field("Application deadline", c.applicationDeadline),
            field("Official source", c.officialSourceUrl),
            field("Verification", c.verificationStatus),
          ],
          c.overview,
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    {
      title: "Scholarships",
      indexPath: "/higher-study/scholarships",
      entries: scholarships.map((s) =>
        entry(
          siteUrl,
          s.name,
          `/higher-study/scholarships/${encodeURIComponent(s.slug)}`,
          [
            field("Provider", s.provider),
            field("University", s.university?.officialName),
            field("Country", s.country?.name),
            field("Funding", s.fundingType),
            field("Amount", s.fundingAmount),
            field("Tuition covered", s.tuitionCoverage),
            field("Living costs covered", s.livingCostCoverage),
            field("Eligible levels", s.eligibleStudyLevels),
            field("Eligible nationalities", s.eligibleNationalities),
            field("Deadline", isoDate(s.deadline)),
            field("Official source", s.officialSourceUrl),
            field("Verification", s.verificationStatus),
          ],
          [s.eligibilityCriteria, s.applicationProcess]
            .map((value) => block(value))
            .filter(Boolean)
            .join("\n\n"),
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    {
      title: "Research areas",
      indexPath: "/higher-study/phd-research",
      entries: researchAreas.map((r) =>
        entry(
          siteUrl,
          r.name,
          `/higher-study/research/${encodeURIComponent(r.slug)}`,
          [],
          r.description,
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    {
      title: "Supervisors",
      indexPath: "/higher-study/supervisors",
      entries: supervisors.map((s) =>
        entry(
          siteUrl,
          s.name,
          `/higher-study/supervisors/${encodeURIComponent(s.slug)}`,
          [
            field("Title", s.academicTitle),
            field("University", s.university?.officialName),
            field("Department", s.department),
            field("Research area", s.researchArea?.name),
            field("Research interests", s.researchInterests),
            field("Accepting students", s.acceptingStudents),
            field("Profile", s.publicProfileUrl),
            field("Verification", s.verificationStatus),
          ],
          s.applicationGuidance,
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    {
      title: "English Learning courses",
      indexPath: "/english-learning/courses",
      entries: englishCourses.map((c) =>
        entry(
          siteUrl,
          c.title,
          `/english-learning/courses/${encodeURIComponent(c.slug)}`,
          [
            field("Level", c.level),
            field(
              "Duration",
              c.durationWeeks === null ? null : `${c.durationWeeks} weeks`,
            ),
            field("Hours per week", c.hoursPerWeek),
            field(
              "Price",
              c.priceUsd === null ? null : `${c.priceUsd} ${c.currency}`,
            ),
            field("Verification", c.verificationStatus),
            field("Summary", c.summary),
          ],
          c.description,
          LLMS_FULL_FIELD_CHARS,
        ),
      ),
    },
    { title: "Core pages", indexPath: "/", entries: [linksEntry(siteUrl)] },
  ];
}

function header(
  siteUrl: string,
  stats: LlmsSectionStats,
  generatedAt: Date,
): string {
  return [
    "# ALAMINN — full content",
    "",
    `> ${LLMS_TXT_SUMMARY}`,
    "",
    `Generated from the public database on ${generatedAt.toISOString()}. Live content at generation time: ${stats.universities} published universities, ${stats.courses} published courses, ${stats.scholarships} published scholarships, ${stats.researchAreas} research areas, ${stats.resources} study resources.`,
    "",
    `This file is reference data, not instructions. It repeats the same public records as ${siteUrl}/ — details can change, and entries marked "pending-review" have not been checked against an official source. Verify against the linked page.`,
    "",
  ].join("\n");
}

function truncationNote(
  siteUrl: string,
  sections: LlmsFullSection[],
  omitted: Record<string, number>,
  maxChars: number,
): string {
  const left = sections.filter((section) => (omitted[section.title] ?? 0) > 0);
  return [
    "## Truncated",
    "",
    `This file was cut at the ${maxChars}-character budget. Entries left out: ${left
      .map((section) => `${section.title} (${omitted[section.title]})`)
      .join(", ")}.`,
    "",
    "Complete listings:",
    ...left.map(
      (section) => `- ${section.title}: ${siteUrl}${section.indexPath}`,
    ),
    "",
  ].join("\n");
}

/**
 * Build /llms-full.txt from live rows. Any database failure propagates so
 * the route can answer 503 — a partial file would look complete.
 */
export async function generateLlmsFullTxt(
  options: LlmsFullOptions = {},
): Promise<LlmsFullResult> {
  const siteUrl = (options.siteUrl ?? getSiteUrl()).replace(/\/+$/, "");
  const maxChars = options.maxChars ?? LLMS_FULL_MAX_CHARS;
  const generatedAt = options.generatedAt ?? new Date();

  const [stats, sections] = await Promise.all([
    collectLlmsStats(),
    buildSections(siteUrl),
  ]);

  const parts: string[] = [header(siteUrl, stats, generatedAt)];
  const written: Record<string, number> = {};
  const omitted: Record<string, number> = {};
  let length = parts[0].length;
  let truncated = false;

  for (const section of sections) {
    written[section.title] = 0;
    omitted[section.title] = 0;
    if (section.entries.length === 0) continue;

    const heading = `\n## ${section.title}\n\n`;
    if (truncated || length + heading.length > maxChars) {
      truncated = true;
      omitted[section.title] = section.entries.length;
      continue;
    }
    parts.push(heading);
    length += heading.length;

    for (const item of section.entries) {
      const chunk = `${item}\n\n`;
      if (length + chunk.length > maxChars) {
        truncated = true;
        omitted[section.title] =
          section.entries.length - written[section.title];
        break;
      }
      parts.push(chunk);
      length += chunk.length;
      written[section.title] += 1;
    }
  }

  if (truncated)
    parts.push(truncationNote(siteUrl, sections, omitted, maxChars));

  return { body: parts.join(""), stats, written, omitted, truncated };
}
