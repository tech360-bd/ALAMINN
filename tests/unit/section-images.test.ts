import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PAGE_IMAGES,
  SECTION_IMAGES,
  type ImageShape,
  type SectionImageData,
} from "@/lib/section-images";

/**
 * One image per topic, in a frame that fits it.
 *
 * `recommendations` only renders when the instance has endorsements, so it
 * is listed but not rendered on every instance.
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
  "resources",
  "faq",
  "verification",
  "workWithMe",
  "socialHub",
  "newsletter",
  "contactFinale",
];

/**
 * The standard frames, as width ÷ height.
 *
 * `native` is not a fixed frame: the component reads the file's own ratio and
 * sizes the frame to it, so it cannot crop. There is no ratio to compare
 * against, which is why the crop test skips it.
 */
const FRAMES: Record<Exclude<ImageShape, "native">, [number, number]> = {
  circle: [1, 1],
  square: [1, 1],
  landscape: [16, 10],
  tall: [3, 4],
  story: [9, 16],
  wide: [21, 9],
};

/** A frame may hide at most this share of a picture. */
const MAX_CROP = 0.25;

/** Real pixel size of a JPEG from its SOF marker. */
function jpegSize(buffer: Buffer): [number, number] | null {
  if (buffer.readUInt16BE(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buffer.readUInt16BE(offset + 7), buffer.readUInt16BE(offset + 5)];
    }
    offset += 2 + length;
  }
  return null;
}

/** Real pixel size of a PNG from its IHDR chunk. */
function pngSize(buffer: Buffer): [number, number] | null {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

function svgSize(buffer: Buffer): [number, number] | null {
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 4096));
  if (!/<svg[\s>]/i.test(text)) return null;
  const width = text.match(/\bwidth=["']([0-9]+(?:\.[0-9]+)?)/i);
  const height = text.match(/\bheight=["']([0-9]+(?:\.[0-9]+)?)/i);
  if (width && height) return [Number(width[1]), Number(height[1])];
  const viewBox = text.match(/\bviewBox=["']\s*[0-9.+-]+\s+[0-9.+-]+\s+([0-9.]+)\s+([0-9.]+)/i);
  if (viewBox) return [Number(viewBox[1]), Number(viewBox[2])];
  return null;
}

function imageSize(file: string): [number, number] {
  const buffer = readFileSync(file);
  const size = pngSize(buffer) ?? jpegSize(buffer) ?? svgSize(buffer);
  expect(size, `${file} is a PNG, JPEG, or SVG with dimensions`).not.toBeNull();
  return size as [number, number];
}

/**
 * The share of the picture that `object-fit: cover` hides in its frame.
 * The picture is scaled until it covers the frame in both directions, so
 * the visible share is the frame area divided by the scaled picture area.
 */
function croppedShare(
  [width, height]: [number, number],
  [frameWidth, frameHeight]: [number, number],
): number {
  const scale = Math.max(frameWidth / width, frameHeight / height);
  return 1 - (frameWidth / (width * scale)) * (frameHeight / (height * scale));
}

const all: [string, SectionImageData][] = [
  ...Object.entries(SECTION_IMAGES),
  ...Object.entries(PAGE_IMAGES),
];

describe("section images", () => {
  const entries: [string, SectionImageData][] = Object.entries(SECTION_IMAGES);

  it("give every section that needs one an image", () => {
    expect(entries.map(([key]) => key).sort()).toEqual([...SECTIONS].sort());
  });

  it("point at files that are in public/ and describe what they show", () => {
    for (const [key, image] of all) {
      expect(
        existsSync(join(process.cwd(), "public", image.src)),
        `${key}: ${image.src}`,
      ).toBe(true);
      expect(image.alt.trim().length, key).toBeGreaterThan(20);
      expect(image.alt, key).toMatch(/^Al Aminn |^A |^An /);
    }
  });

  it("say in the alt text when an image is generated or edited", () => {
    for (const [key, image] of all) {
      if (image.src.startsWith("/sections/")) {
        expect(image.alt, key).toContain("AI-generated");
      } else {
        expect(image.alt, key).not.toContain("AI-generated");
      }
    }
  });

  it("keep the focus inside the image", () => {
    for (const [key, image] of all) {
      if (image.focus !== undefined) {
        expect(image.focus, key).toMatch(/^\d{1,3}% \d{1,3}%$/);
      }
    }
  });

  it("name a frame that is one of the standard frames", () => {
    const allowed = new Set([...Object.keys(FRAMES), "native"]);
    for (const [key, image] of all) {
      if (image.shape !== undefined) {
        expect([...allowed], key).toContain(image.shape);
      }
    }
  });

  it("show each picture in a frame that hides at most a quarter of it", () => {
    for (const [key, image] of all) {
      const size = imageSize(join(process.cwd(), "public", image.src));
      expect(size[0], `${key} width`).toBeGreaterThan(0);
      expect(size[1], `${key} height`).toBeGreaterThan(0);
      const shape = image.shape ?? "landscape";
      // A native frame follows the picture, so it hides nothing.
      if (shape === "native") continue;
      const frame = FRAMES[shape];
      const cropped = croppedShare(size, frame);
      expect(
        cropped,
        `${key}: ${image.src} is ${size[0]}×${size[1]} in a ${shape} frame`,
      ).toBeLessThanOrEqual(MAX_CROP + 1e-9);
    }
  });

  it("only use the circle frame for portraits", () => {
    for (const [key, image] of all) {
      if (image.shape !== "circle") continue;
      expect(image.src, key).toMatch(/portrait|professional-lifestyle/);
    }
  });

  it("never maps banned fake-person or misleading section images", () => {
    const banned = new Set([
      "/sections/owner-profile-tech.jpg",
      "/sections/impact.jpg",
      "/sections/recommendations.jpg",
      "/sections/insights.jpg",
      "/sections/resources.jpg",
      "/sections/faq.jpg",
      "/sections/newsletter.jpg",
      "/sections/case-studies.jpg",
      "/sections/work-with-me.jpg",
      "/sections/hero.jpg",
      "/sections/alo-labs.jpg",
      "/sections/audience-pathways.jpg",
      "/sections/latest-updates.jpg",
      "/sections/my-work.jpg",
      "/sections/work-system.jpg",
    ]);
    for (const [key, image] of all) {
      expect(banned.has(image.src), `${key} maps banned fake-person image ${image.src}`).toBe(false);
      const alt = image.alt.toLowerCase();
      expect(alt.includes("al aminn") && image.src.startsWith("/sections/"), `${key} must not present an AI-generated person as Al Aminn`).toBe(false);
    }
  });

  it("keeps the media press-kit and work-with-me hero on genuine professional imagery", () => {
    expect(PAGE_IMAGES.mediaPressKit.src).toBe("/gallery/professional-portrait.jpg");
    expect(PAGE_IMAGES.workWithMeHero.src).toBe("/gallery/professional-portrait.jpg");
    expect(SECTION_IMAGES.workWithMe.src).toBe("/gallery/professional-portrait.jpg");
  });
});
