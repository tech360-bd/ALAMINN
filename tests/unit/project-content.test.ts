import { describe, expect, it } from "vitest";
import {
  caseLines,
  caseStudySections,
  categoryLabel,
  confidentialityLabel,
  dateRange,
  evidenceLabel,
  evidenceNote,
  heroMobileAlt,
  paragraphs,
  projectCover,
  projectHero,
  projectPictures,
  statusLabel,
  technologyList,
  type ProjectRecord,
} from "@/lib/projects/content";
import { serializeProjectGallery } from "@/lib/projects/fields";

function project(over: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    slug: "example-project",
    name: "Example Project",
    featured: false,
    subtitle: null,
    category: "software",
    shortDescription: "A short description.",
    fullDescription: "",
    businessProblem: null,
    approvedRole: null,
    responsibilities: null,
    solution: null,
    architecture: null,
    technologies: null,
    workflows: null,
    outputs: null,
    outcomes: null,
    evidenceStatus: "unverified",
    confidentiality: "public",
    status: "planned",
    approvedUrl: null,
    logo: null,
    coverMedia: null,
    objectives: null,
    modules: null,
    challenges: null,
    roadmap: null,
    coverAlt: null,
    coverFocus: null,
    coverCaption: null,
    coverRatio: null,
    heroImage: null,
    heroAlt: null,
    heroFocus: null,
    heroCaption: null,
    heroRatio: null,
    heroMobileImage: null,
    heroMobileAlt: null,
    galleryItems: null,
    startDate: null,
    endDate: null,
    ...over,
  };
}

describe("project case-study content", () => {
  it("labels statuses, evidence and confidentiality in plain words", () => {
    expect(statusLabel("in-testing")).toBe("In testing");
    expect(statusLabel("on-hold")).toBe("On hold");
    expect(statusLabel("something-else")).toBe("something-else");
    expect(evidenceLabel("evidence-uploaded")).toBe("Evidence uploaded");
    expect(evidenceNote("unverified")).toMatch(/no supporting evidence/i);
    expect(confidentialityLabel("summary-only")).toBe("Summary only");
    expect(categoryLabel("professional-brand")).toBe("professional brand");
  });

  it("reads a timeline without inventing one", () => {
    expect(dateRange(null, null)).toBeNull();
    expect(dateRange(new Date("2024-03-01T00:00:00Z"), null)).toBe("2024 — present");
    expect(dateRange(new Date("2023-01-01T00:00:00Z"), new Date("2025-06-01T00:00:00Z"))).toBe(
      "2023 — 2025",
    );
    expect(dateRange(new Date("2024-01-01T00:00:00Z"), new Date("2024-12-01T00:00:00Z"))).toBe("2024");
    expect(dateRange(null, new Date("2025-06-01T00:00:00Z"))).toBe("Until 2025");
  });

  it("splits text into paragraphs on blank lines", () => {
    expect(paragraphs(null)).toEqual([]);
    expect(paragraphs("  ")).toEqual([]);
    expect(paragraphs("One.\n\nTwo.\nTwo again.")).toEqual(["One.", "Two.\nTwo again."]);
  });

  it("reads a list line's stage tag, title and text", () => {
    expect(
      caseLines(
        [
          "[implemented] Public site — the pages visitors read",
          "- [tested] Media privacy: public and private folders",
          "• Plain line",
          "2. [PLANNED] ALO Labs connection — approved workflows on request",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      { tag: "implemented", label: "Public site", text: "the pages visitors read" },
      { tag: "tested", label: "Media privacy", text: "public and private folders" },
      { tag: null, label: null, text: "Plain line" },
      { tag: "planned", label: "ALO Labs connection", text: "approved workflows on request" },
    ]);
  });

  it("keeps a line whole when it has no tag and no short title", () => {
    expect(caseLines("A sentence that is simply a sentence.")).toEqual([
      { tag: null, label: null, text: "A sentence that is simply a sentence." },
    ]);
    // A hyphen inside a word is not a title separator.
    expect(caseLines("A well-known approach")).toEqual([
      { tag: null, label: null, text: "A well-known approach" },
    ]);
    // An unknown tag is left as text rather than silently dropped.
    expect(caseLines("[draft] Something")[0].text).toBe("[draft] Something");
  });

  it("lists technologies without empties or duplicates", () => {
    expect(technologyList(" Next.js , Prisma ,next.js, ")).toEqual(["Next.js", "Prisma"]);
    expect(technologyList(null)).toEqual([]);
  });

  it("shows a record's own cover with its own details", () => {
    const cover = projectCover(
      project({
        coverMedia: "/uploads/cover.jpg",
        coverAlt: "The dashboard",
        coverFocus: "50% 20%",
        coverCaption: "The dashboard at launch",
        coverRatio: "4:3",
      }),
    );
    expect(cover).toEqual({
      url: "/uploads/cover.jpg",
      alt: "The dashboard",
      focus: "50% 20%",
      caption: "The dashboard at launch",
      credit: null,
      mobileUrl: null,
      ratio: "4:3",
    });
  });

  it("falls back to the project's default picture when it has none", () => {
    const cover = projectCover(project({ slug: "tech360" }));
    expect(cover?.url).toBe("/projects/tech360-cover.jpg");
    expect(cover?.alt).toMatch(/AI-generated image/);
    expect(cover?.caption).toBe("Concept illustration — not a screenshot of the product.");
    expect(cover?.ratio).toBe("16:10");
    // A project with no default and no cover has no picture at all.
    expect(projectCover(project())).toBeNull();
  });

  it("never shows an address the site would not render", () => {
    expect(projectCover(project({ coverMedia: "javascript:alert(1)" }))).toBeNull();
    expect(projectCover(project({ coverMedia: "//evil.example/a.jpg" }))).toBeNull();
    expect(projectCover(project({ coverMedia: "http://example.com/a.jpg" }))).toBeNull();
  });

  it("uses the hero when there is one and the cover otherwise", () => {
    const withHero = project({
      coverMedia: "/uploads/cover.jpg",
      coverAlt: "The cover",
      heroImage: "/uploads/hero.jpg",
      heroAlt: "The hero",
      heroFocus: "50% 10%",
      heroRatio: "21:9",
      heroMobileImage: "/uploads/hero-phone.jpg",
      heroMobileAlt: "The hero on a phone",
    });
    const hero = projectHero(withHero);
    expect(hero).toMatchObject({
      url: "/uploads/hero.jpg",
      alt: "The hero",
      focus: "50% 10%",
      ratio: "21:9",
      mobileUrl: "/uploads/hero-phone.jpg",
    });
    expect(heroMobileAlt(withHero, hero!)).toBe("The hero on a phone");

    const coverOnly = project({ coverMedia: "/uploads/cover.jpg", coverAlt: "The cover" });
    expect(projectHero(coverOnly)).toMatchObject({ url: "/uploads/cover.jpg", alt: "The cover" });
    expect(projectHero(project())).toBeNull();
  });

  it("reads the project's own pictures by placement, in order", () => {
    const record = project({
      galleryItems: serializeProjectGallery([
        { url: "/a.jpg", alt: "A", focus: null, caption: null, credit: null, mobileUrl: null, placement: "demo" },
        { url: "/b.jpg", alt: "", focus: "50% 50%", caption: "B", credit: null, mobileUrl: "/b-phone.jpg", placement: "architecture" },
        { url: "/c.jpg", alt: "C", focus: null, caption: null, credit: null, mobileUrl: null, placement: "overview" },
      ]),
    });
    expect(projectPictures(record, "demo").map((p) => p.url)).toEqual(["/a.jpg"]);
    expect(projectPictures(record, "architecture")[0]).toMatchObject({
      url: "/b.jpg",
      alt: "Example Project — picture",
      mobileUrl: "/b-phone.jpg",
      caption: "B",
    });
    expect(projectPictures(record, "demo", "overview").map((p) => p.url)).toEqual(["/a.jpg", "/c.jpg"]);
    expect(projectPictures(project(), "demo")).toEqual([]);
  });

  it("names the eleven parts of a case study and says which are written", () => {
    const sections = caseStudySections(project());
    expect(sections).toHaveLength(11);
    expect(sections.map((s) => s.id)).toEqual([
      "overview",
      "problem",
      "architecture",
      "stack",
      "modules",
      "workflows",
      "role",
      "pictures",
      "challenges",
      "outcomes",
      "roadmap",
    ]);
    expect(sections.map((s) => s.number)).toEqual([
      "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11",
    ]);
    // A record with nothing written has only the status part.
    expect(sections.filter((s) => s.available).map((s) => s.id)).toEqual(["outcomes"]);

    const written = caseStudySections(
      project({
        fullDescription: "The overview.",
        businessProblem: "The problem.",
        architecture: "The architecture.",
        technologies: "Next.js",
        modules: "Core — the first module",
        workflows: "Draft — a draft is returned",
        approvedRole: "Owner",
        galleryItems: serializeProjectGallery([
          { url: "/a.jpg", alt: "A", focus: null, caption: null, credit: null, mobileUrl: null, placement: "demo" },
        ]),
        challenges: "Speed — it was slow",
        roadmap: "Next — the next step",
      }),
    );
    expect(written.every((s) => s.available)).toBe(true);
  });
});
