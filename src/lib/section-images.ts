/**
 * One image per topic, in a standard frame.
 *
 * The owner supplied the pictures and the picture style: dark, glowing
 * blue-and-orange technology graphics, plus his own photographs for the
 * personal sections. This file is the single place that says which picture
 * belongs to which topic and which standard frame it is shown in, so a
 * picture is never squeezed into a frame that does not fit it.
 *
 * Frames (`shape`) are chosen from the picture's own proportions:
 *
 *   circle     1:1, a raised disc with a ring — portraits only
 *   landscape  16:10 — wide pictures
 *   square     1:1   — square pictures
 *   tall       3:4   — portrait pictures
 *   story      9:16  — phone-shaped pictures
 *   wide       21:9  — hero banners
 *
 * `tests/unit/section-images.test.ts` reads every file's real dimensions
 * and fails when a frame would crop more than a quarter of a picture.
 *
 * `/sections/owner-*` are the owner's own uploads, kept at their own
 * proportions; the other `/sections/*` files are AI-generated scenes and
 * the alt text says so. `/gallery/*` are the owner's photographs.
 * `/visuals/*` are original SVG illustrations created for this site.
 *
 * To replace a picture, change its `src` (and `shape`) here; no section or
 * page needs to change.
 */

export type ImageShape =
  | "circle"
  | "landscape"
  | "square"
  | "tall"
  | "story"
  | "wide"
  /** The picture's own proportions — the frame follows the file. */
  | "native";

export interface SectionImageData {
  src: string;
  alt: string;
  /** CSS `object-position` for the crop, e.g. `"50% 15%"`. */
  focus?: string;
  /** Standard frame; defaults to `landscape`. */
  shape?: ImageShape;
}

/** The homepage: one picture for each of the nineteen sections. */
export const SECTION_IMAGES = {
  hero: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  expertise: {
    src: "/visuals/projects-delivery.svg",
    alt: "A diagram showing eight capability areas for operations, growth, education, CRM, AI, marketing, technology, and team management",
    focus: "50% 50%",
    shape: "landscape",
  },
  myWork: {
    src: "/visuals/projects-delivery.svg",
    alt: "A project delivery diagram showing strategy, design, build, and launch stages",
    focus: "50% 50%",
    shape: "landscape",
  },
  workSystem: {
    src: "/visuals/work-system-process.svg",
    alt: "An eight-stage work system diagram from discovery to scale",
    focus: "50% 50%",
    shape: "landscape",
  },
  impact: {
    src: "/visuals/impact-evidence.svg",
    alt: "An evidence-led impact framework showing baseline, intervention, measurement, and review",
    focus: "50% 50%",
    shape: "landscape",
  },
  ecosystem: {
    src: "/visuals/ecosystem-map.svg",
    alt: "An ecosystem map showing Alaminn.info, ALO Education, ALO Labs, and TECH360 connected by governed workflows",
    focus: "50% 50%",
    shape: "landscape",
  },
  caseStudies: {
    src: "/visuals/case-study-evidence.svg",
    alt: "A case study evidence framework showing context, challenge, role, intervention, system, and outcome",
    focus: "50% 50%",
    shape: "landscape",
  },
  recommendations: {
    src: "/visuals/verification-trail.svg",
    alt: "A verification trail diagram showing evidence, validation, review, and approval",
    focus: "50% 50%",
    shape: "landscape",
  },
  aloLabs: {
    src: "/visuals/alo-labs-governance.svg",
    alt: "A governed AI workflow diagram showing agents, human approval, permissions, and audit logging",
    focus: "50% 50%",
    shape: "landscape",
  },
  audiencePathways: {
    src: "/visuals/audience-pathways.svg",
    alt: "A pathway diagram showing entry points for businesses, students, universities, and teams",
    focus: "50% 50%",
    shape: "landscape",
  },
  insights: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout showing articles, playbooks, and field notes",
    focus: "50% 50%",
    shape: "landscape",
  },
  resources: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout representing practical resources and guides",
    focus: "50% 50%",
    shape: "landscape",
  },
  faq: {
    src: "/visuals/verification-trail.svg",
    alt: "A verification and clarity diagram representing structured answers and evidence",
    focus: "50% 50%",
    shape: "landscape",
  },
  verification: {
    src: "/visuals/verification-trail.svg",
    alt: "A verification trail diagram showing evidence, validation, review, and approval",
    focus: "50% 50%",
    shape: "landscape",
  },
  workWithMe: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  socialHub: {
    src: "/visuals/community-map.svg",
    alt: "A community connection map showing groups, discussions, and shared resources",
    focus: "50% 50%",
    shape: "landscape",
  },
  newsletter: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout representing newsletter editions and insights",
    focus: "50% 50%",
    shape: "landscape",
  },
  contactFinale: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie",
    focus: "50% 22%",
    shape: "circle",
  },
} satisfies Record<string, SectionImageData>;

/**
 * The other public pages. A page reuses the picture of its topic, so the
 * same topic always looks the same wherever it appears.
 */
export const PAGE_IMAGES = {
  // /about
  aboutHero: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  aboutFocus: {
    src: "/visuals/projects-delivery.svg",
    alt: "A diagram showing capability areas across operations, growth, education, CRM, AI, and technology",
    focus: "50% 50%",
    shape: "landscape",
  },
  aboutCareer: {
    src: "/gallery/workspace-university-desk.jpg",
    alt: "Al Aminn at a university information desk in the United Kingdom",
    focus: "50% 35%",
    shape: "tall",
  },
  aboutExpertise: {
    src: "/visuals/projects-delivery.svg",
    alt: "A project delivery diagram showing strategy, design, build, and launch stages",
    focus: "50% 50%",
    shape: "landscape",
  },
  aboutPhilosophy: {
    src: "/visuals/work-system-process.svg",
    alt: "An eight-stage work system diagram from discovery to scale",
    focus: "50% 50%",
    shape: "landscape",
  },
  aboutEcosystem: {
    src: "/visuals/ecosystem-map.svg",
    alt: "An ecosystem map showing Alaminn.info, ALO Education, ALO Labs, and TECH360 connected by governed workflows",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /impact
  impactHero: {
    src: "/visuals/impact-evidence.svg",
    alt: "An evidence-led impact framework showing baseline, intervention, measurement, and review",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /projects
  projectsHero: {
    src: "/visuals/projects-delivery.svg",
    alt: "A project delivery diagram showing strategy, design, build, and launch stages",
    focus: "50% 50%",
    shape: "landscape",
  },
  projectsList: {
    src: "/visuals/alo-labs-governance.svg",
    alt: "A governed AI workflow diagram showing agents, human approval, permissions, and audit logging",
    focus: "50% 50%",
    shape: "landscape",
  },
  projectsCaseStudies: {
    src: "/visuals/case-study-evidence.svg",
    alt: "A case study evidence framework showing context, challenge, role, intervention, system, and outcome",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /insights
  insightsHero: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout showing articles, playbooks, and field notes",
    focus: "50% 50%",
    shape: "landscape",
  },
  insightsArticles: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout representing published articles and insights",
    focus: "50% 50%",
    shape: "landscape",
  },
  insightsResources: {
    src: "/visuals/projects-delivery.svg",
    alt: "A structured delivery diagram representing practical resources and toolkits",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /journal — the journal hub reuses the writing-desk picture
  journalHero: {
    src: "/visuals/insights-editorial.svg",
    alt: "An editorial layout showing journal stories, articles, and case studies",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /case-studies
  caseStudiesHero: {
    src: "/visuals/case-study-evidence.svg",
    alt: "A case study evidence framework showing context, challenge, role, intervention, system, and outcome",
    focus: "50% 50%",
    shape: "landscape",
  },
  caseStudiesFeatured: {
    src: "/visuals/impact-evidence.svg",
    alt: "An evidence-led impact framework showing baseline, intervention, measurement, and review",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /work-with-me
  workWithMeHero: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  workWithMeEngagements: {
    src: "/visuals/projects-delivery.svg",
    alt: "A project delivery diagram showing structured engagement stages from strategy to launch",
    focus: "50% 50%",
    shape: "landscape",
  },
  workWithMeServices: {
    src: "/visuals/work-system-process.svg",
    alt: "An eight-stage work system diagram from discovery to scale",
    focus: "50% 50%",
    shape: "landscape",
  },
  workWithMeProcess: {
    src: "/visuals/work-system-process.svg",
    alt: "An eight-stage work system diagram from discovery to scale",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /ecosystem and its platforms
  ecosystemHero: {
    src: "/visuals/ecosystem-map.svg",
    alt: "An ecosystem map showing Alaminn.info, ALO Education, ALO Labs, and TECH360 connected by governed workflows",
    focus: "50% 50%",
    shape: "landscape",
  },
  aloEducation: {
    src: "/gallery/workspace-university-desk.jpg",
    alt: "Al Aminn at a university information desk in the United Kingdom",
    focus: "50% 35%",
    shape: "tall",
  },
  aloEducationCampus: {
    src: "/gallery/campus-hero.jpg",
    alt: "A university campus seen from its main road",
    focus: "50% 50%",
    shape: "landscape",
  },
  aloLabs: {
    src: "/visuals/alo-labs-governance.svg",
    alt: "A governed AI workflow diagram showing agents, human approval, permissions, and audit logging",
    focus: "50% 50%",
    shape: "landscape",
  },
  aloLabsGovernance: {
    src: "/visuals/verification-trail.svg",
    alt: "A verification trail diagram showing evidence, validation, review, and approval",
    focus: "50% 50%",
    shape: "landscape",
  },
  tech360: {
    src: "/visuals/projects-delivery.svg",
    alt: "A project delivery diagram showing strategy, design, build, and launch stages",
    focus: "50% 50%",
    shape: "landscape",
  },
  tech360Delivery: {
    src: "/visuals/work-system-process.svg",
    alt: "An eight-stage work system diagram from discovery to scale",
    focus: "50% 50%",
    shape: "landscape",
  },
  ecosystemProjects: {
    src: "/visuals/ecosystem-map.svg",
    alt: "An ecosystem map showing Alaminn.info, ALO Education, ALO Labs, and TECH360 connected by governed workflows",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /media
  mediaHero: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  mediaPressKit: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  // /higher-study and /english-learning
  higherStudy: {
    src: "/gallery/campus-hero.jpg",
    alt: "A university campus seen from its main road",
    focus: "50% 50%",
    shape: "landscape",
  },
  englishLearning: {
    src: "/sections/english-learning.jpg",
    alt: "An open book with glowing speech bubbles rising from its pages (AI-generated image)",
    focus: "50% 50%",
    shape: "landscape",
  },
  // /community
  communityHero: {
    src: "/visuals/community-map.svg",
    alt: "A community connection map showing groups, discussions, and shared resources",
    focus: "50% 50%",
    shape: "landscape",
  },
} satisfies Record<string, SectionImageData>;
