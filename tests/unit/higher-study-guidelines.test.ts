import { describe, expect, it } from "vitest";
import {
  buildGuidelineSections,
  formatGuidelineDate,
  guidelineFileName,
  parseOfficialSources,
  type GuidelineCountryInput,
} from "@/lib/higher-study/guidelines";
import { renderGuidelinePdf } from "@/lib/higher-study/guideline-pdf";

const BASE = "https://alaminn.info";

const verifiedCountry: GuidelineCountryInput = {
  slug: "uk",
  name: "United Kingdom",
  region: "Europe",
  overview: "A major destination for international students.",
  educationSystem: "Three-year bachelor's degrees in England and Wales.",
  studyLevels: "bachelors, masters, phd",
  popularSubjects: "Business, Computer Science",
  tuitionFeeRange: "£11,000–£38,000 per year (verify per course)",
  livingCostRange: "£1,023–£1,334 per month inside London (verify)",
  majorStudentCities: "London, Manchester, Edinburgh",
  admissionRequirements: "Higher secondary certificate with strong grades.",
  englishRequirements: "Universities typically require IELTS or equivalent.",
  availableIntakes: "September, January",
  applicationDeadlines: "UCAS equal consideration 29 January.",
  scholarshipsAvailable: true,
  researchOpportunities: true,
  requiredDocuments: "Passport, transcripts",
  officialSources: JSON.stringify([
    "https://www.ucas.com/",
    { url: "https://www.gov.uk/student-visa" },
  ]),
  officialSourceUrl: "https://www.britishcouncil.org/",
  lastVerifiedAt: "2026-11-01T00:00:00.000Z",
};

describe("destination guidelines content", () => {
  it("builds every required section from verified record fields", () => {
    const sections = buildGuidelineSections(verifiedCountry, BASE);
    const headings = sections.map((s) => s.heading);
    expect(headings[0]).toContain("United Kingdom");
    expect(headings).toContain("Tuition and living-cost considerations");
    expect(headings).toContain("English-language requirements");
    expect(headings).toContain("Application preparation checklist");
    expect(headings).toContain("Intakes and deadlines");
    expect(headings).toContain("Official sources");
    expect(headings).toContain("Apply through ALO Education");

    const flat = sections.flatMap((s) => s.lines).join("\n");
    expect(flat).toContain("£11,000–£38,000");
    expect(flat).toContain("IELTS");
    expect(flat).toContain("September, January");
    expect(flat).toContain("https://www.ucas.com/");
    expect(flat).toContain(`${BASE}/higher-study/apply`);
    expect(flat).toContain("course-finder?countrySlug=uk");
  });

  it("says 'not yet verified' instead of inventing facts for sparse records", () => {
    const sections = buildGuidelineSections(
      { slug: "sweden", name: "Sweden", region: "Europe" },
      BASE,
    );
    const flat = sections.flatMap((s) => s.lines).join("\n");
    expect(flat).toContain("Not yet verified in our destination record");
    expect(flat).toContain(" being compiled");
    // No fabricated tuition band or deadline appears.
    expect(flat).not.toMatch(/SEK|£\d|tuition is £/);
  });

  it("keeps only https official sources and dedupes them", () => {
    const sources = parseOfficialSources(
      JSON.stringify([
        "http://insecure.example.com/",
        "javascript:alert(1)",
        "https://www.gov.uk/",
        "https://www.gov.uk/",
        { url: "https://www.ucas.com/" },
        { noUrl: true },
        42,
      ]),
    );
    expect(sources).toEqual(["https://www.gov.uk/", "https://www.ucas.com/"]);
    expect(parseOfficialSources("not json")).toEqual([]);
    expect(parseOfficialSources(null)).toEqual([]);
  });

  it("names downloads deterministically and formats verified dates", () => {
    expect(guidelineFileName("United Kingdom!")).toBe("alaminn-guidelines-unitedkingdom.pdf");
    expect(guidelineFileName("new-zealand")).toBe("alaminn-guidelines-new-zealand.pdf");
    expect(formatGuidelineDate("2026-11-01T00:00:00Z")).toBe("2026-11-01");
    expect(formatGuidelineDate("garbage")).toBeNull();
    expect(formatGuidelineDate(null)).toBeNull();
  });
});

describe("guideline PDF rendering", () => {
  it("renders a real multi-section PDF document", async () => {
    const pdf = await renderGuidelinePdf({
      country: verifiedCountry,
      sections: buildGuidelineSections(verifiedCountry, BASE),
      generatedFor: "2026-12-25",
    });
    const header = new TextDecoder().decode(pdf.slice(0, 8));
    expect(header).toContain("%PDF");
    expect(pdf.length).toBeGreaterThan(4000);
  });

  it("renders the honest fallback guide for a sparse destination", async () => {
    const sparse: GuidelineCountryInput = { slug: "sweden", name: "Sweden" };
    const pdf = await renderGuidelinePdf({
      country: sparse,
      sections: buildGuidelineSections(sparse, BASE),
      generatedFor: "2026-12-25",
    });
    expect(new TextDecoder().decode(pdf.slice(0, 8))).toContain("%PDF");
    expect(pdf.length).toBeGreaterThan(3000);
  });
});
