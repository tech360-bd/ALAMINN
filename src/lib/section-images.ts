/**
 * One image per homepage section.
 *
 * `/sections/*` are images made from the owner's uploads: five are the
 * uploads themselves (one is cropped), the rest were generated or edited so
 * that the person in them is the owner. Those are not documentary
 * photographs of the owner in those places, and their alt text says so. The
 * entries that point at `/gallery/*` are the owner's own photographs, which
 * are also in the gallery.
 *
 * To replace an image, change its `src` here; no section needs to change.
 */
export interface SectionImageData {
  src: string;
  alt: string;
  /** CSS `object-position` for the 16:10 crop, e.g. `"50% 15%"`. */
  focus?: string;
}

export const SECTION_IMAGES = {
  hero: {
    src: "/sections/hero.jpg",
    alt: "Al Aminn in a dark suit in a glass office at dusk (AI-generated portrait)",
    focus: "50% 30%",
  },
  expertise: {
    src: "/sections/expertise.jpg",
    alt: "Al Aminn in profile wearing glasses, surrounded by digital circuitry (AI-generated image)",
    focus: "50% 15%",
  },
  myWork: {
    src: "/sections/my-work.jpg",
    alt: "Al Aminn at a desk with a laptop and an open notebook (AI-generated image)",
  },
  workSystem: {
    src: "/sections/work-system.jpg",
    alt: "Al Aminn beside a holographic model of a city and a world map (AI-generated image)",
    focus: "50% 20%",
  },
  impact: {
    src: "/sections/impact.jpg",
    alt: "An orange heads-up display of gauges and data panels (AI-generated image)",
  },
  ecosystem: {
    src: "/sections/ecosystem.jpg",
    alt: "A globe of city lights connected by data lines (AI-generated image)",
  },
  caseStudies: {
    src: "/sections/case-studies.jpg",
    alt: "Al Aminn at a laptop with a glowing blue orb and app icons (AI-generated image)",
    focus: "50% 3%",
  },
  recommendations: {
    src: "/gallery/event-colleagues-group.jpg",
    alt: "Al Aminn with two colleagues at an event",
    focus: "50% 15%",
  },
  aloLabs: {
    src: "/sections/alo-labs.jpg",
    alt: "Al Aminn in a control room in front of a wall of dashboards (AI-generated image)",
  },
  audiencePathways: {
    src: "/sections/audience-pathways.jpg",
    alt: "Al Aminn explaining a plan on a tablet to a client (AI-generated image)",
  },
  insights: {
    src: "/sections/insights.jpg",
    alt: "Al Aminn writing in a notebook at a desk with books and a laptop (AI-generated image)",
  },
  latestUpdates: {
    src: "/gallery/workspace-university-desk.jpg",
    alt: "Al Aminn at a table with a laptop in front of a UK university banner",
    focus: "50% 45%",
  },
  resources: {
    src: "/sections/resources.jpg",
    alt: "A circular process diagram of gears and icons (AI-generated image)",
  },
  faq: {
    src: "/gallery/professional-lifestyle.jpg",
    alt: "Al Aminn in a dark suit beside a pool",
    focus: "50% 30%",
  },
  verification: {
    src: "/sections/verification.jpg",
    alt: "A glowing core inside a technical diagram (AI-generated image)",
  },
  workWithMe: {
    src: "/gallery/event-colleague-outdoor.jpg",
    alt: "Al Aminn with a colleague at an outdoor event",
    focus: "50% 12%",
  },
  socialHub: {
    src: "/sections/social-hub.jpg",
    alt: "A phone surrounded by floating app screens (AI-generated image)",
  },
  newsletter: {
    src: "/gallery/event-photo.jpg",
    alt: "Al Aminn seated at a café table",
    focus: "50% 20%",
  },
  contactFinale: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie",
    focus: "50% 22%",
  },
} satisfies Record<string, SectionImageData>;
