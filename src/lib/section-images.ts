/**
 * One image per homepage section.
 *
 * Every image is chosen so that its subject is the subject of the section:
 * the FAQ image shows a question, the newsletter image an envelope, the
 * recommendations image a handshake, the resources image a checklist, and
 * so on.
 *
 * `/sections/*` are AI-generated or AI-edited images: most were generated
 * from the owner's portrait so that the person in them is the owner, and
 * three are the owner's own uploads (`ecosystem`, `verification` — both
 * cropped to 16:10 — and `social-hub`). None of them is a documentary
 * photograph of the owner in those places, and the alt text says so.
 * `contactFinale` is the owner's own portrait from `/gallery/*`.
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
    alt: "Al Aminn pointing at a wall screen of rising bar charts in a boardroom (AI-generated image)",
    focus: "25% 50%",
  },
  ecosystem: {
    src: "/sections/ecosystem.jpg",
    alt: "A city built on a circuit board, seen from above (AI-generated image)",
  },
  caseStudies: {
    src: "/sections/case-studies.jpg",
    alt: "Al Aminn at a laptop with a glowing blue orb and app icons (AI-generated image)",
    focus: "50% 3%",
  },
  recommendations: {
    src: "/sections/recommendations.jpg",
    alt: "Al Aminn shaking hands with a client in an office lobby (AI-generated image)",
    focus: "50% 58%",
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
    src: "/sections/latest-updates.jpg",
    alt: "Al Aminn writing an article on a laptop at a desk (AI-generated image)",
    focus: "0% 50%",
  },
  resources: {
    src: "/sections/resources.jpg",
    alt: "Al Aminn reviewing a printed checklist at a desk (AI-generated image)",
  },
  faq: {
    src: "/sections/faq.jpg",
    alt: "Al Aminn at a table with a glowing question mark behind him (AI-generated image)",
    focus: "20% 50%",
  },
  verification: {
    src: "/sections/verification.jpg",
    alt: "A circular scanner with a glowing core (AI-generated image)",
  },
  workWithMe: {
    src: "/sections/work-with-me.jpg",
    alt: "Al Aminn explaining a flowchart on a whiteboard to a client (AI-generated image)",
    focus: "0% 50%",
  },
  socialHub: {
    src: "/sections/social-hub.jpg",
    alt: "A phone surrounded by floating app screens (AI-generated image)",
  },
  newsletter: {
    src: "/sections/newsletter.jpg",
    alt: "Al Aminn typing on a laptop with a glowing envelope icon (AI-generated image)",
    focus: "50% 25%",
  },
  contactFinale: {
    src: "/gallery/professional-portrait.jpg",
    alt: "Al Aminn in a dark suit and tie",
    focus: "50% 22%",
  },
} satisfies Record<string, SectionImageData>;
