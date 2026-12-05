import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SECTION_IMAGES, type SectionImageData } from "@/lib/section-images";

/**
 * One image per homepage section. `recommendations` only renders when the
 * instance has endorsements, so it is listed but not rendered on every
 * instance.
 */
const SECTIONS = [
  "hero",
  "expertise",
  "myWork",
  "workSystem",
  "impact",
  "ecosystem",
  "caseStudies",
  "recommendations",
  "aloLabs",
  "audiencePathways",
  "insights",
  "latestUpdates",
  "resources",
  "faq",
  "verification",
  "workWithMe",
  "socialHub",
  "newsletter",
  "contactFinale",
];

describe("section images", () => {
  const entries: [string, SectionImageData][] = Object.entries(SECTION_IMAGES);

  it("give every section that needs one an image", () => {
    expect(entries.map(([key]) => key).sort()).toEqual([...SECTIONS].sort());
  });

  it("point at files that are in public/ and describe what they show", () => {
    for (const [key, image] of entries) {
      expect(
        existsSync(join(process.cwd(), "public", image.src)),
        `${key}: ${image.src}`,
      ).toBe(true);
      expect(image.alt.trim().length, key).toBeGreaterThan(20);
      expect(image.alt, key).toMatch(/^Al Aminn |^A |^An /);
    }
  });

  it("say in the alt text when an image is generated or edited", () => {
    for (const [key, image] of entries) {
      if (image.src.startsWith("/sections/")) {
        expect(image.alt, key).toContain("AI-generated");
      } else {
        expect(image.alt, key).not.toContain("AI-generated");
      }
    }
  });

  it("keep the focus inside the image", () => {
    for (const [key, image] of entries) {
      if (image.focus !== undefined) {
        expect(image.focus, key).toMatch(/^\d{1,3}% \d{1,3}%$/);
      }
    }
  });
});
