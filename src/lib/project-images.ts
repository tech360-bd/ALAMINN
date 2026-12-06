/**
 * The default picture for each project.
 * --------------------------------------
 * A project's own cover and hero (set in the admin console) always win.
 * This file is the fallback for a project that has no picture yet, so the
 * cards, the homepage panel and the project's page never show an empty
 * frame, and so the description, focal point and frame of a default picture
 * live in one place.
 *
 * `/projects/*-cover.jpg` are concept illustrations made for this site.
 * They are not screenshots of the products: the alt text and the caption
 * say so. `alaminn-info` is the exception — its cover is a real screenshot
 * of the site itself.
 *
 * `tests/unit/project-images.test.ts` checks that every file named here
 * exists, is a JPEG or PNG and that a default frame would not crop away
 * more than a quarter of the picture.
 */
import type { CoverRatio } from "@/lib/journal/visibility";

export interface ProjectImageDefault {
  src: string;
  alt: string;
  /** CSS `object-position` for the crop, e.g. `"50% 40%"`. */
  focus?: string;
  caption?: string;
  credit?: string;
  /** The frame the picture is shown in; defaults to 16:10. */
  ratio?: CoverRatio;
}

export interface ProjectImageSet {
  cover: ProjectImageDefault;
  /** Used at the top of the project's page when the record has no hero. */
  hero?: ProjectImageDefault;
}

const CONCEPT_CAPTION = "Concept illustration — not a screenshot of the product.";

export const PROJECT_IMAGES: Record<string, ProjectImageSet> = {
  "alo-education": {
    cover: {
      src: "/projects/alo-education-cover.jpg",
      alt: "Concept illustration: a glass globe linked by glowing arcs to a small university campus, with a graduation cap beside it (AI-generated image)",
      focus: "50% 50%",
      caption: CONCEPT_CAPTION,
      ratio: "16:10",
    },
  },
  "alo-labs-agent-hub": {
    cover: {
      src: "/projects/alo-labs-agent-hub-cover.jpg",
      alt: "Concept illustration: a glowing core of rings inside a glass chamber, surrounded by orbiting nodes (AI-generated image)",
      focus: "50% 50%",
      caption: CONCEPT_CAPTION,
      ratio: "16:10",
    },
  },
  "english-ai": {
    cover: {
      src: "/projects/english-ai-cover.jpg",
      alt: "Concept illustration: an open book of light with speech bubbles and sound waves rising into a neural network (AI-generated image)",
      focus: "50% 55%",
      caption: CONCEPT_CAPTION,
      ratio: "16:10",
    },
  },
  "icla-global-academy": {
    cover: {
      src: "/projects/icla-global-academy-cover.jpg",
      alt: "Concept illustration: a glass and timber academy building beside a glowing staircase of lesson cards (AI-generated image)",
      focus: "50% 50%",
      caption: CONCEPT_CAPTION,
      ratio: "16:10",
    },
  },
  tech360: {
    cover: {
      src: "/projects/tech360-cover.jpg",
      alt: "Concept illustration: layered translucent software panels floating above a circuit board (AI-generated image)",
      focus: "50% 50%",
      caption: CONCEPT_CAPTION,
      ratio: "16:10",
    },
  },
  "alaminn-info": {
    cover: {
      src: "/projects/alaminn-info-cover.jpg",
      alt: "The Alaminn.info homepage: the owner's portrait beside the headline, with the project ecosystem below",
      focus: "50% 0%",
      caption: "Screenshot of the Alaminn.info homepage.",
      ratio: "16:10",
    },
  },
};
