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
    src: "/sections/owner-profile-tech.jpg",
    alt: "Al Aminn in profile wearing glasses, surrounded by digital circuitry (AI-generated image)",
    focus: "50% 20%",
    shape: "tall",
  },
  myWork: {
    src: "/sections/owner-laptop-icons.jpg",
    alt: "A laptop surrounded by floating marketing and business icons (AI-generated image)",
    shape: "square",
  },
  workSystem: {
    src: "/sections/owner-world-map.jpg",
    alt: "A world map above a glowing city, joined by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "tall",
  },
  impact: {
    src: "/sections/impact.jpg",
    alt: "Al Aminn pointing at a wall screen of rising bar charts in a boardroom (AI-generated image)",
    focus: "25% 50%",
    shape: "landscape",
  },
  ecosystem: {
    src: "/sections/owner-circuit-city.jpg",
    alt: "A city built on a circuit board, seen from above (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  caseStudies: {
    src: "/sections/owner-orb.jpg",
    alt: "A glowing orange core inside a dark interface of rings and panels (AI-generated image)",
    focus: "50% 55%",
    shape: "story",
  },
  recommendations: {
    src: "/sections/recommendations.jpg",
    alt: "Al Aminn shaking hands with a client in an office lobby (AI-generated image)",
    focus: "50% 58%",
    shape: "square",
  },
  aloLabs: {
    src: "/sections/owner-control-room.jpg",
    alt: "A control room with a holographic spaceship above a wall of dashboards (AI-generated image)",
    focus: "50% 40%",
    shape: "tall",
  },
  audiencePathways: {
    src: "/sections/owner-network.jpg",
    alt: "A network of people and screens connected by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "story",
  },
  insights: {
    src: "/sections/insights.jpg",
    alt: "Al Aminn writing in a notebook at a desk with books and a laptop (AI-generated image)",
    shape: "landscape",
  },
  latestUpdates: {
    src: "/sections/latest-updates.jpg",
    alt: "Al Aminn writing an article on a laptop at a desk (AI-generated image)",
    focus: "0% 50%",
    shape: "landscape",
  },
  resources: {
    src: "/sections/resources.jpg",
    alt: "Al Aminn reviewing a printed checklist at a desk (AI-generated image)",
    shape: "landscape",
  },
  faq: {
    src: "/sections/faq.jpg",
    alt: "Al Aminn at a table with a glowing question mark behind him (AI-generated image)",
    focus: "20% 50%",
    shape: "landscape",
  },
  verification: {
    src: "/sections/owner-scanner.jpg",
    alt: "A circular scanner with a glowing core (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  workWithMe: {
    src: "/gallery/event-photo.jpg",
    alt: "Al Aminn on a phone call outdoors in the evening",
    focus: "50% 30%",
    shape: "tall",
  },
  socialHub: {
    src: "/sections/owner-phone.jpg",
    alt: "A phone surrounded by floating app screens (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  newsletter: {
    src: "/sections/newsletter.jpg",
    alt: "Al Aminn typing on a laptop with a glowing envelope icon (AI-generated image)",
    focus: "50% 25%",
    shape: "square",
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
    src: "/sections/owner-profile-tech.jpg",
    alt: "Al Aminn in profile wearing glasses, surrounded by digital circuitry (AI-generated image)",
    focus: "50% 20%",
    shape: "tall",
  },
  aboutCareer: {
    src: "/gallery/event-photo.jpg",
    alt: "Al Aminn on a phone call outdoors in the evening",
    focus: "50% 30%",
    shape: "tall",
  },
  aboutExpertise: {
    src: "/sections/owner-laptop-icons.jpg",
    alt: "A laptop surrounded by floating marketing and business icons (AI-generated image)",
    shape: "square",
  },
  aboutPhilosophy: {
    src: "/sections/owner-world-map.jpg",
    alt: "A world map above a glowing city, joined by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "tall",
  },
  aboutEcosystem: {
    src: "/sections/owner-circuit-city.jpg",
    alt: "A city built on a circuit board, seen from above (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  // /impact
  impactHero: {
    src: "/sections/impact.jpg",
    alt: "Al Aminn pointing at a wall screen of rising bar charts in a boardroom (AI-generated image)",
    focus: "25% 50%",
    shape: "landscape",
  },
  // /projects
  projectsHero: {
    src: "/sections/owner-laptop-icons.jpg",
    alt: "A laptop surrounded by floating marketing and business icons (AI-generated image)",
    shape: "square",
  },
  projectsList: {
    src: "/sections/owner-control-room.jpg",
    alt: "A control room with a holographic spaceship above a wall of dashboards (AI-generated image)",
    focus: "50% 40%",
    shape: "tall",
  },
  projectsCaseStudies: {
    src: "/sections/owner-orb.jpg",
    alt: "A glowing orange core inside a dark interface of rings and panels (AI-generated image)",
    focus: "50% 55%",
    shape: "story",
  },
  // /insights
  insightsHero: {
    src: "/sections/insights.jpg",
    alt: "Al Aminn writing in a notebook at a desk with books and a laptop (AI-generated image)",
    shape: "landscape",
  },
  insightsArticles: {
    src: "/sections/owner-orb.jpg",
    alt: "An abstract network orb representing connected written insights (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  insightsResources: {
    src: "/sections/owner-network.jpg",
    alt: "An illustrated operations dashboard with connected workflow panels (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  // /journal — the journal hub reuses the writing-desk picture
  journalHero: {
    src: "/sections/insights.jpg",
    alt: "Al Aminn writing in a notebook at a desk with books and a laptop (AI-generated image)",
    shape: "landscape",
  },
  // /case-studies
  caseStudiesHero: {
    src: "/sections/owner-orb.jpg",
    alt: "A glowing orange core inside a dark interface of rings and panels (AI-generated image)",
    focus: "50% 55%",
    shape: "story",
  },
  caseStudiesFeatured: {
    src: "/sections/case-studies.jpg",
    alt: "Al Aminn at a laptop with a glowing blue orb and app icons (AI-generated image)",
    focus: "50% 3%",
    shape: "square",
  },
  // /work-with-me
  workWithMeHero: {
    src: "/gallery/event-photo.jpg",
    alt: "Al Aminn on a phone call outdoors in the evening",
    focus: "50% 30%",
    shape: "tall",
  },
  workWithMeEngagements: {
    src: "/sections/work-with-me.jpg",
    alt: "Al Aminn explaining a flowchart on a whiteboard to a client (AI-generated image)",
    focus: "0% 50%",
    shape: "landscape",
  },
  workWithMeServices: {
    src: "/sections/owner-laptop-icons.jpg",
    alt: "A laptop surrounded by floating marketing and business icons (AI-generated image)",
    shape: "square",
  },
  workWithMeProcess: {
    src: "/sections/owner-world-map.jpg",
    alt: "A world map above a glowing city, joined by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "tall",
  },
  // /ecosystem and its platforms
  ecosystemHero: {
    src: "/sections/owner-circuit-city.jpg",
    alt: "A city built on a circuit board, seen from above (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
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
    src: "/sections/owner-control-room.jpg",
    alt: "A control room with a holographic spaceship above a wall of dashboards (AI-generated image)",
    focus: "50% 40%",
    shape: "tall",
  },
  aloLabsGovernance: {
    src: "/sections/owner-scanner.jpg",
    alt: "A circular scanner with a glowing core (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  tech360: {
    src: "/sections/tech360.jpg",
    alt: "A laptop with a column of light and connected nodes rising from its screen (AI-generated image)",
    focus: "50% 50%",
    shape: "tall",
  },
  tech360Delivery: {
    src: "/sections/owner-phone.jpg",
    alt: "A phone surrounded by floating app screens (AI-generated image)",
    focus: "50% 50%",
    shape: "story",
  },
  ecosystemProjects: {
    src: "/sections/owner-network.jpg",
    alt: "A network of people and screens connected by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "story",
  },
  // /media
  mediaHero: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie, photographed in a studio",
    focus: "50% 22%",
    shape: "circle",
  },
  mediaPressKit: {
    src: "/gallery/professional-lifestyle.jpg",
    alt: "Al Aminn in a blue suit beside a pool at a resort",
    focus: "50% 25%",
    shape: "square",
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
    src: "/sections/owner-network.jpg",
    alt: "A network of people and screens connected by lines of light (AI-generated image)",
    focus: "50% 45%",
    shape: "story",
  },
} satisfies Record<string, SectionImageData>;
