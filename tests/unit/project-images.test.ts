import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROJECT_IMAGES } from "@/lib/project-images";
import { COVER_RATIOS, type CoverRatio } from "@/lib/journal/visibility";

/**
 * The default picture of every project must exist, be a real JPEG or PNG,
 * carry a description, and fit the frame it is shown in.
 */

/** A frame may hide at most this share of a picture. */
const MAX_CROP = 0.25;

const RATIO: Record<CoverRatio, number> = {
  "16:10": 16 / 10,
  "4:3": 4 / 3,
  "1:1": 1,
  "3:4": 3 / 4,
  "9:16": 9 / 16,
  "21:9": 21 / 9,
};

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

function pngSize(buffer: Buffer): [number, number] | null {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

function imageSize(file: string): [number, number] {
  const buffer = readFileSync(file);
  const size = pngSize(buffer) ?? jpegSize(buffer);
  expect(size, `${file} is a PNG or JPEG`).not.toBeNull();
  return size as [number, number];
}

const entries = Object.entries(PROJECT_IMAGES);

describe("default project pictures", () => {
  it("gives every default picture a real file, a description and a valid frame", () => {
    for (const [slug, set] of entries) {
      for (const picture of [set.cover, set.hero].filter(Boolean)) {
        const file = join(process.cwd(), "public", picture!.src.replace(/^\//, ""));
        expect(existsSync(file), `${slug}: ${picture!.src} exists`).toBe(true);
        expect(picture!.src.startsWith("/projects/"), `${slug}: picture lives under /projects`).toBe(true);
        expect(picture!.alt.trim().length, `${slug}: alt text`).toBeGreaterThan(20);
        expect(picture!.focus ?? "50% 50%", `${slug}: focal point`).toMatch(/^\d{1,3}% \d{1,3}%$/);
        if (picture!.ratio) {
          expect(COVER_RATIOS, `${slug}: frame`).toContain(picture!.ratio);
        }
      }
    }
  });

  it("never crops a default picture by more than a quarter", () => {
    for (const [slug, set] of entries) {
      for (const picture of [set.cover, set.hero].filter(Boolean)) {
        const file = join(process.cwd(), "public", picture!.src.replace(/^\//, ""));
        const [width, height] = imageSize(file);
        expect(width, `${slug}: at least 1200px wide`).toBeGreaterThanOrEqual(1200);
        const frame = RATIO[picture!.ratio ?? "16:10"];
        const pictureRatio = width / height;
        // The share of the picture the frame hides, along its longer side.
        const hidden = pictureRatio > frame ? 1 - frame / pictureRatio : 1 - pictureRatio / frame;
        expect(hidden, `${slug}: ${picture!.src} in ${picture!.ratio ?? "16:10"}`).toBeLessThanOrEqual(MAX_CROP);
      }
    }
  });

  it("says that a concept illustration is generated and not a screenshot", () => {
    for (const [slug, set] of entries) {
      const picture = set.cover;
      if (picture.src.includes("alaminn-info")) continue;
      expect(picture.alt, `${slug}: alt text names the source`).toMatch(/AI-generated image/);
      expect(picture.caption, `${slug}: caption says it is not a screenshot`).toMatch(
        /not a screenshot/i,
      );
    }
  });
});
