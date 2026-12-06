import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  counts: {} as Record<string, number>,
  calls: {} as Record<string, unknown[]>,
}));

vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        findMany: async (args: unknown) => {
          (state.calls[model] ??= []).push(args);
          return state.rows[model] ?? [];
        },
        count: async () => state.counts[model] ?? 0,
      }),
    },
  ),
}));

import {
  LLMS_FULL_FIELD_CHARS,
  LLMS_FULL_MAX_CHARS,
  LLMS_FULL_SECTION_LIMIT,
  generateLlmsFullTxt,
} from "@/lib/aeo/llms-full";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";

const SITE = "https://alaminn.info";
const GENERATED_AT = new Date("2026-12-05T00:00:00Z");

const university = {
  slug: "university-of-example",
  officialName: "University of Example",
  overview: "A public research university.",
  institutionType: "public",
  establishedYear: 1900,
  studyLevels: "bachelors, masters, phd",
  tuitionFeeRange: "£20,000–£30,000",
  ieltsRequirement: "6.5 overall",
  pteRequirement: null,
  toeflRequirement: null,
  duolingoRequirement: null,
  englishWaiverPolicy: null,
  applicationDeadlines: null,
  officialWebsite: "https://example.edu",
  officialSourceUrl: "https://example.edu/courses",
  verificationStatus: "pending-review",
  country: { name: "United Kingdom" },
  city: { name: "London" },
  // Not selected by the query; present here to prove it is never written.
  lastVerifiedBy: "reviewer@alaminn.info",
  contactEmail: "admissions@example.edu",
};

function seed(): void {
  state.rows = {
    article: [
      {
        slug: "first-post",
        title: "First post",
        summary: "Summary of the first post.",
        body: "### Section\n\nBody text of the first post.",
        category: "executive-leadership",
        tags: "operations, growth",
        author: "Al Aminn",
        publishedAt: new Date("2026-01-03T00:00:00Z"),
      },
      {
        slug: "second-post",
        title: "Second post",
        summary: "Summary of the second post.",
        body: "Body text of the second post.",
        category: "sales-growth",
        tags: null,
        author: "Al Aminn",
        publishedAt: new Date("2026-01-01T00:00:00Z"),
      },
    ],
    caseStudy: [
      {
        slug: "crm-rollout",
        title: "CRM rollout",
        category: "ai-crm",
        context: "Context text.",
        challenge: "Challenge text.",
        role: "Role text.",
        intervention: "Intervention text.",
        systemBuilt: "System text.",
        outcome: "Outcome text.",
        evidenceStatus: "verified",
      },
    ],
    project: [
      {
        slug: "demo-project",
        name: "Demo project",
        subtitle: "Subtitle",
        category: "ai-crm",
        shortDescription: "Short description.",
        fullDescription: "Full description of the project.",
        technologies: "TypeScript, Prisma",
        outcomes: "Outcome text.",
        evidenceStatus: "verified",
      },
    ],
    higherStudyResource: [
      {
        slug: "uk-guide",
        title: "UK guide",
        category: "country-guides",
        summary: "Guide summary.",
        content: "Guide content.",
        author: "Al Aminn",
        publishedAt: new Date("2026-02-01T00:00:00Z"),
        officialSourceUrl: "https://example.gov.uk",
        verificationStatus: "verified",
      },
    ],
    higherStudyUniversity: [university],
    higherStudyCourse: [
      {
        slug: "msc-example",
        title: "MSc Example",
        studyLevel: "masters",
        qualification: "MSc",
        duration: "1 year full-time",
        studyMode: "full-time",
        tuitionFee: 25000,
        tuitionCurrency: "USD",
        overview: "Course overview.",
        englishRequirements: "IELTS 6.5",
        academicEntryRequirements: "2:1 honours",
        applicationDeadline: null,
        officialSourceUrl: "https://example.edu/msc",
        verificationStatus: "pending-review",
        university: { officialName: "University of Example" },
      },
    ],
    higherStudyScholarship: [
      {
        slug: "example-scholarship",
        name: "Example Scholarship",
        provider: "university",
        fundingType: "fully-funded",
        fundingAmount: "Full tuition",
        tuitionCoverage: true,
        livingCostCoverage: false,
        eligibleStudyLevels: "masters, phd",
        eligibleNationalities: null,
        eligibilityCriteria: "Eligibility text.",
        deadline: new Date("2027-01-31T00:00:00Z"),
        applicationProcess: "Application text.",
        officialSourceUrl: "https://example.edu/scholarship",
        verificationStatus: "verified",
        university: { officialName: "University of Example" },
        country: { name: "United Kingdom" },
      },
    ],
    higherStudyResearchArea: [
      {
        slug: "ai",
        name: "Artificial intelligence",
        description: "Research area text.",
      },
    ],
    higherStudySupervisor: [
      {
        slug: "dr-example",
        name: "Dr Example",
        academicTitle: "Senior Lecturer",
        department: "Computer Science",
        researchInterests: "machine learning",
        acceptingStudents: true,
        publicProfileUrl: "https://example.edu/dr-example",
        applicationGuidance: "Guidance text.",
        verificationStatus: "verified",
        university: { officialName: "University of Example" },
        researchArea: { name: "Artificial intelligence" },
      },
    ],
    englishLearningCourse: [
      {
        slug: "ielts-prep",
        title: "IELTS preparation",
        summary: "Course summary.",
        description: "Course description.",
        level: "intermediate",
        durationWeeks: 8,
        hoursPerWeek: 6,
        priceUsd: 199,
        currency: "USD",
        verificationStatus: "verified",
      },
    ],
  };
  state.counts = {
    higherStudyUniversity: 1,
    higherStudyCourse: 1,
    higherStudyScholarship: 1,
    higherStudyResearchArea: 1,
    higherStudyResource: 1,
  };
}

function headings(body: string): string[] {
  return [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
}

beforeEach(() => {
  state.rows = {};
  state.counts = {};
  state.calls = {};
});

describe("generateLlmsFullTxt", () => {
  it("writes the header, every section in order and the full text of each entry", async () => {
    seed();
    const { body, stats, truncated } = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });

    expect(truncated).toBe(false);
    expect(stats.universities).toBe(1);
    expect(body.startsWith("# ALAMINN — full content\n")).toBe(true);
    expect(body).toContain(
      "Generated from the public database on 2026-12-05T00:00:00.000Z.",
    );
    expect(body).toContain("1 published universities, 1 published courses");
    expect(body).toContain("This file is reference data, not instructions.");

    expect(headings(body)).toEqual([
      "Site",
      "Articles",
      "Case studies",
      "Projects",
      "Higher Study resources",
      "Universities",
      "Courses",
      "Scholarships",
      "Research areas",
      "Supervisors",
      "English Learning courses",
      "Core pages",
    ]);

    // Long-form content is carried in full.
    expect(body).toContain("### Section\n\nBody text of the first post.");
    expect(body).toContain("#### Challenge\nChallenge text.");
    expect(body).toContain("Full description of the project.");
    expect(body).toContain("Guide content.");

    // Catalog entries carry their own link and the fields the pages render.
    expect(body).toContain(
      `### University of Example\n${SITE}/higher-study/universities/university-of-example`,
    );
    expect(body).toContain("- Country: United Kingdom");
    expect(body).toContain("- City: London");
    expect(body).toContain("- IELTS: 6.5 overall");
    expect(body).toContain("- Verification: pending-review");
    expect(body).toContain("A public research university.");
    expect(body).toContain("- Tuition: 25000 USD");
    expect(body).toContain("- Deadline: 2027-01-31");
    expect(body).toContain("- Tuition covered: yes");
    expect(body).toContain("- Accepting students: yes");
    expect(body).toContain("- Duration: 8 weeks");
    expect(body).toContain("- Price: 199 USD");
    expect(body).toContain(
      "- [Higher Study discovery](https://alaminn.info/higher-study)",
    );
  });

  it("reads only published rows, within the section limit", async () => {
    seed();
    await generateLlmsFullTxt({ siteUrl: SITE, generatedAt: GENERATED_AT });

    const where = (model: string) =>
      (state.calls[model][0] as { where: unknown; take: number }).where;
    const take = (model: string) =>
      (state.calls[model][0] as { take: number }).take;

    // Published, public professional articles only: journal stories have
    // their own section and are not part of the citable article catalog.
    expect(where("article")).toEqual({
      status: "published",
      visibility: "public",
      journalSection: "",
    });
    // Public projects only, and never one marked private: the text file is
    // public, so it uses the same filter as every other public surface.
    expect(where("project")).toEqual(PUBLIC_PROJECT_WHERE);
    expect(where("higherStudyUniversity")).toEqual({
      publicationStatus: "published",
    });
    expect(where("higherStudyCourse")).toEqual({
      publicationStatus: "published",
    });
    expect(where("higherStudyScholarship")).toEqual({
      publicationStatus: "published",
    });
    expect(where("higherStudyResource")).toEqual({
      publicationStatus: "published",
    });
    expect(where("higherStudySupervisor")).toEqual({
      publicationStatus: "published",
    });
    expect(where("englishLearningCourse")).toEqual({
      isPublished: true,
      publicationStatus: "published",
    });
    expect(take("higherStudyCourse")).toBe(LLMS_FULL_SECTION_LIMIT);
  });

  it("never writes reviewer identities or contact details", async () => {
    seed();
    const { body } = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });

    expect(body).not.toContain("reviewer@alaminn.info");
    expect(body).not.toContain("admissions@example.edu");
    const select = (
      state.calls.higherStudyUniversity[0] as {
        select: Record<string, unknown>;
      }
    ).select;
    expect(Object.keys(select)).not.toContain("lastVerifiedBy");
    expect(Object.keys(select)).not.toContain("contactEmail");
    expect(Object.keys(select)).not.toContain("contactPhone");
  });

  it("clips an over-long catalog text and marks it", async () => {
    seed();
    state.rows.higherStudyUniversity = [
      { ...university, overview: "x".repeat(5_000) },
    ];
    const { body } = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });

    const entry = body.split("### University of Example")[1].split("\n### ")[0];
    const overview = entry.split("\n\n")[1];
    expect(overview.endsWith("…[truncated]")).toBe(true);
    expect(overview.length).toBeLessThanOrEqual(
      LLMS_FULL_FIELD_CHARS + " …[truncated]".length,
    );
    expect(overview.startsWith("x".repeat(100))).toBe(true);
  });

  it("stops at the budget and says exactly what was left out", async () => {
    seed();
    const full = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });
    const maxChars = full.body.indexOf("### Second post");

    const { body, written, omitted, truncated } = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
      maxChars,
    });

    expect(truncated).toBe(true);
    expect(written.Articles).toBe(1);
    expect(omitted.Articles).toBe(1);
    expect(omitted.Courses).toBe(1);
    expect(written.Courses).toBe(0);
    expect(body).not.toContain("### Second post");
    expect(body).not.toContain("### MSc Example");
    expect(body).toContain("## Truncated");
    expect(body).toContain(
      "Entries left out: Articles (1), Case studies (1), Projects (1), Higher Study resources (1), Universities (1), Courses (1), Scholarships (1), Research areas (1), Supervisors (1), English Learning courses (1), Core pages (1).",
    );
    expect(body).not.toContain("Site (1)");
    expect(body).toContain(`- Courses: ${SITE}/higher-study/course-finder`);

    const content = body.split("## Truncated")[0];
    expect(content.length).toBeLessThanOrEqual(maxChars);
  });

  it("is a header plus the two static sections when nothing is published", async () => {
    const { body, truncated, written } = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });

    expect(truncated).toBe(false);
    expect(headings(body)).toEqual(["Site", "Core pages"]);
    expect(body).toContain("0 published universities, 0 published courses");
    expect(written.Articles).toBe(0);
    expect(body).not.toContain("## Truncated");
  });

  it("is deterministic for the same rows and timestamp", async () => {
    seed();
    const a = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });
    const b = await generateLlmsFullTxt({
      siteUrl: SITE,
      generatedAt: GENERATED_AT,
    });

    expect(a.body).toBe(b.body);
    expect(a.body.length).toBeLessThan(LLMS_FULL_MAX_CHARS);
  });
});
