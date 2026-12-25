/**
 * Destination Guidelines — content model for the downloadable PDF guide.
 * --------------------------------------------------------------------
 * The guide is generated per destination from the HigherStudyCountry
 * database record merged with the COUNTRIES_LIST constants. Every fact
 * comes from those fields; when a field has not been verified yet the
 * section says so plainly and points to the official sources instead of
 * inventing tuition figures, deadlines or requirements.
 */

export interface GuidelineCountryInput {
  slug: string;
  name: string;
  region?: string | null;
  overview?: string | null;
  educationSystem?: string | null;
  studyLevels?: string | null;
  popularSubjects?: string | null;
  tuitionFeeRange?: string | null;
  livingCostRange?: string | null;
  majorStudentCities?: string | null;
  admissionRequirements?: string | null;
  englishRequirements?: string | null;
  availableIntakes?: string | null;
  applicationDeadlines?: string | null;
  scholarshipsAvailable?: boolean | null;
  researchOpportunities?: boolean | null;
  requiredDocuments?: string | null;
  studentVisaOverview?: string | null;
  officialSources?: string | null;
  officialSourceUrl?: string | null;
  lastVerifiedAt?: Date | string | null;
}

export interface GuidelineSection {
  heading: string;
  /** Paragraphs and bullet lines, already prefixed ("• ") where bulleted. */
  lines: string[];
}

const NOT_VERIFIED =
  "Not yet verified in our destination record — please confirm on the official university or government sources listed at the end of this guide before applying.";

/** Parse the JSON official-sources field; keep only safe https URLs. */
export function parseOfficialSources(raw?: string | null): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const urls: string[] = [];
  for (const item of parsed) {
    const candidate = typeof item === "string" ? item : (item as { url?: unknown })?.url;
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate.trim());
      if (url.protocol === "https:" && !urls.includes(url.href)) {
        urls.push(url.href);
      }
    } catch {
      /* ignore malformed entries */
    }
    if (urls.length >= 10) break;
  }
  return urls;
}

function splitCsv(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function bullets(items: string[]): string[] {
  return items.map((item) => `• ${item}`);
}

export function guidelineFileName(slug: string): string {
  const safe = slug.replace(/[^a-z0-9-]/gi, "").toLowerCase();
  return `alaminn-guidelines-${safe || "destination"}.pdf`;
}

/**
 * Build the guide sections for one destination. Pure and database-free
 * so the content rules (verified facts vs honest fallbacks) are testable.
 */
export function buildGuidelineSections(
  country: GuidelineCountryInput,
  baseUrl: string,
): GuidelineSection[] {
  const name = country.name;
  const finderUrl = `${baseUrl}/higher-study/course-finder?countrySlug=${encodeURIComponent(country.slug)}`;
  const sections: GuidelineSection[] = [];

  sections.push({
    heading: `Destination overview — ${name}`,
    lines: [
      country.overview?.trim() ||
        `A verified overview for ${name} is being compiled. Until then, use the Course Finder and the official sources in this guide to plan your application.`,
      ...(country.region ? [`Region: ${country.region}`] : []),
      ...(country.majorStudentCities
        ? [`Major student cities: ${country.majorStudentCities}`]
        : []),
      ...(country.educationSystem
        ? [`Education system: ${country.educationSystem}`]
        : []),
    ],
  });

  const levels = splitCsv(country.studyLevels);
  const subjects = splitCsv(country.popularSubjects);
  sections.push({
    heading: "Study levels & course search guidance",
    lines: [
      ...(levels.length > 0
        ? levels
        : [
            `Study-level availability varies by university in ${name}. Search the Course Finder filtered to ${name} to see foundation through PhD programmes currently listed.`,
            NOT_VERIFIED,
          ]),
      `Course Finder (filtered to ${name}): ${finderUrl}`,
      ...(subjects.length > 0
        ? ["Popular subject areas recorded for this destination:", ...bullets(subjects)]
        : []),
    ],
  });

  sections.push({
    heading: "Tuition and living-cost considerations",
    lines: [
      ...(country.tuitionFeeRange
        ? [`Tuition fee range (as recorded): ${country.tuitionFeeRange}`]
        : [
            "Tuition is set by each university and programme. No verified range is recorded for this destination yet, so treat any third-party figure with caution and confirm the exact fee on the university's official course page.",
            NOT_VERIFIED,
          ]),
      ...(country.livingCostRange
        ? [`Living costs (as recorded): ${country.livingCostRange}`]
        : [
            "Budget for accommodation, food, local transport and insurance on top of tuition, and check the current figure on official government student-visa pages before applying.",
          ]),
    ],
  });

  sections.push({
    heading: "Scholarships",
    lines: [
      country.scholarshipsAvailable
        ? `Scholarship opportunities are recorded for ${name}. Eligibility, coverage and deadlines are set by each university or funder — confirm details on official sources and check our Scholarship Finder before applying.`
        : `No scholarship availability is recorded for ${name} in our destination record yet. Individual universities may still offer awards; check official course pages and our Scholarship Finder.`,
      `Scholarship Finder: ${baseUrl}/higher-study/scholarships`,
    ],
  });

  sections.push({
    heading: "English-language requirements",
    lines: [
      country.englishRequirements?.trim() ||
        `Each university in ${name} sets its own English-language requirements (for example IELTS, TOEFL, PTE or Duolingo English Test scores) and may accept alternatives. Always check the English requirement on the official course page for your exact programme — do not rely on a single headline score.`,
      `English learning support: ${baseUrl}/english-learning`,
    ],
  });

  const documents = splitCsv(country.requiredDocuments);
  const checklist = [
    ...(country.admissionRequirements
      ? [`Admission requirements (as recorded): ${country.admissionRequirements}`]
      : []),
    "Application preparation checklist:",
    "• Valid passport (check expiry covers your planned study period)",
    "• Academic transcripts and certificates for your highest qualification",
    "• English-language test results, if your chosen university requires them",
    "• Personal statement / statement of purpose tailored to the programme",
    "• References, if the programme asks for them",
    "• Financial evidence documents, as required for the student visa route",
    ...(documents.length > 0
      ? ["Destination-specific documents recorded for this guide:", ...bullets(documents)]
      : []),
  ];
  sections.push({ heading: "Application preparation checklist", lines: checklist });

  sections.push({
    heading: "Intakes and deadlines",
    lines: [
      ...(country.availableIntakes
        ? [`Recorded intakes: ${country.availableIntakes}`]
        : [
            "Intakes and closing dates vary by university and programme. Confirm the intake and deadline for your exact course on its official page.",
            NOT_VERIFIED,
          ]),
      ...(country.applicationDeadlines
        ? [`Recorded deadlines: ${country.applicationDeadlines}`]
        : []),
      `Browse current intakes: ${baseUrl}/higher-study/intakes`,
    ],
  });

  const studentLife = [
    country.studentVisaOverview,
    country.researchOpportunities
      ? "Research opportunities are recorded for this destination — see PhD and research listings in the Course Finder."
      : null,
  ].filter((line): line is string => Boolean(line?.trim()));
  if (studentLife.length > 0) {
    sections.push({ heading: "Student life, visas and research", lines: studentLife });
  }

  const sources = parseOfficialSources(country.officialSources);
  if (country.officialSourceUrl && !sources.includes(country.officialSourceUrl)) {
    try {
      const url = new URL(country.officialSourceUrl);
      if (url.protocol === "https:") sources.unshift(url.href);
    } catch {
      /* ignore */
    }
  }
  sections.push({
    heading: "Official sources",
    lines:
      sources.length > 0
        ? sources
        : [
            "No official source links are recorded for this destination yet. Verify tuition, entry requirements and deadlines on the official website of each university before applying.",
          ],
  });

  sections.push({
    heading: "Apply through ALO Education",
    lines: [
      "Alaminn.info is the discovery and intelligence platform. Formal counselling and application handling are provided by ALO Education.",
      `Start your application pathway: ${baseUrl}/higher-study/apply`,
      `Book a consultation: ${baseUrl}/higher-study/book-consultation`,
    ],
  });

  return sections;
}

export const GUIDELINE_DISCLAIMER =
  "University tuition, entry requirements, scholarships and deadlines change frequently. This guide summarises the information recorded and verified by Alaminn.info at the time of generation and is not a guarantee of admission, scholarship or visa outcome. Always confirm details on the official university source before applying.";

export function formatGuidelineDate(value?: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}
