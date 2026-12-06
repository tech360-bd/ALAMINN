import { describe, expect, it } from "vitest";
import {
  cleanDate,
  cleanPicture,
  cleanProjectGallery,
  isOneOf,
  parseProjectGallery,
  PROJECT_CATEGORIES,
  PROJECT_GALLERY_PLACEMENTS,
  PROJECT_LIMITS,
  PROJECT_STATUSES,
  serializeProjectGallery,
  type ProjectPictureItem,
} from "@/lib/projects/fields";

const item = (over: Partial<ProjectPictureItem> = {}): ProjectPictureItem => ({
  url: "/uploads/a.jpg",
  alt: "A picture",
  focus: "50% 20%",
  caption: null,
  credit: null,
  mobileUrl: null,
  placement: "demo",
  ...over,
});

describe("project field rules", () => {
  it("recognises the listed values only", () => {
    expect(isOneOf(PROJECT_STATUSES, "active")).toBe(true);
    expect(isOneOf(PROJECT_STATUSES, "launched")).toBe(false);
    expect(isOneOf(PROJECT_CATEGORIES, 7)).toBe(false);
    expect(isOneOf(PROJECT_GALLERY_PLACEMENTS, "demo")).toBe(true);
    expect(isOneOf(PROJECT_GALLERY_PLACEMENTS, "footer")).toBe(false);
  });

  it("reads a stored gallery and keeps the stored order", () => {
    const stored = serializeProjectGallery([
      item({ url: "/uploads/one.jpg", alt: "One" }),
      item({ url: "/uploads/two.jpg", alt: "Two", placement: "architecture" }),
    ]);
    const parsed = parseProjectGallery(stored);
    expect(parsed.map((p) => p.url)).toEqual(["/uploads/one.jpg", "/uploads/two.jpg"]);
    expect(parsed[1].placement).toBe("architecture");
    expect(parsed[0].focus).toBe("50% 20%");
  });

  it("ignores anything malformed when reading", () => {
    expect(parseProjectGallery(null)).toEqual([]);
    expect(parseProjectGallery("")).toEqual([]);
    expect(parseProjectGallery("not json")).toEqual([]);
    expect(parseProjectGallery('{"url":"x"}')).toEqual([]);
    expect(parseProjectGallery('[null, 3, {"alt":"no url"}]')).toEqual([]);
    // An unknown placement falls back to the screenshots part.
    expect(parseProjectGallery('[{"url":"/a.jpg","placement":"footer"}]')[0].placement).toBe("demo");
    // A focal point that is not one is dropped, not guessed.
    expect(parseProjectGallery('[{"url":"/a.jpg","focus":"top"}]')[0].focus).toBeNull();
  });

  it("cleans a gallery and keeps every part of a picture", () => {
    const cleaned = cleanProjectGallery([
      {
        url: " /uploads/a.jpg ",
        alt: "  A picture  ",
        focus: "50% 20%",
        caption: " The dashboard ",
        credit: " Al Aminn ",
        mobileUrl: "/uploads/a-phone.jpg",
        placement: "overview",
      },
    ]);
    expect(cleaned.ok).toBe(true);
    if (!cleaned.ok) return;
    expect(parseProjectGallery(cleaned.value)).toEqual([
      {
        url: "/uploads/a.jpg",
        alt: "A picture",
        focus: "50% 20%",
        caption: "The dashboard",
        credit: "Al Aminn",
        mobileUrl: "/uploads/a-phone.jpg",
        placement: "overview",
      },
    ]);
  });

  it("treats an absent gallery as an empty one", () => {
    for (const value of [undefined, null, ""]) {
      const cleaned = cleanProjectGallery(value);
      expect(cleaned).toEqual({ ok: true, value: "[]" });
    }
  });

  it("refuses a gallery that is not a list, is too long or holds a bad picture", () => {
    expect(cleanProjectGallery("nope")).toEqual({ ok: false, field: "galleryItems" });
    expect(cleanProjectGallery({ url: "/a.jpg" })).toEqual({ ok: false, field: "galleryItems" });
    expect(cleanProjectGallery([null])).toEqual({ ok: false, field: "galleryItems" });
    // No address, or an address this site will not render.
    expect(cleanProjectGallery([{ alt: "x" }])).toEqual({ ok: false, field: "galleryItems" });
    expect(cleanProjectGallery([{ url: "//evil.example/a.jpg" }])).toEqual({
      ok: false,
      field: "galleryItems",
    });
    expect(cleanProjectGallery([{ url: "javascript:alert(1)" }])).toEqual({
      ok: false,
      field: "galleryItems",
    });
    // A bad focal point, a bad frame or a bad phone address fails the whole list.
    expect(cleanProjectGallery([{ url: "/a.jpg", focus: "top" }])).toEqual({
      ok: false,
      field: "galleryItems",
    });
    expect(cleanProjectGallery([{ url: "/a.jpg", mobileUrl: "http://example.com/a.jpg" }])).toEqual({
      ok: false,
      field: "galleryItems",
    });
    expect(cleanProjectGallery([{ url: "/a.jpg", alt: "x".repeat(301) }])).toEqual({
      ok: false,
      field: "galleryItems",
    });
    const many = Array.from({ length: PROJECT_LIMITS.galleryItems + 1 }, () => ({ url: "/a.jpg" }));
    expect(cleanProjectGallery(many)).toEqual({ ok: false, field: "galleryItems" });
  });

  it("cleans a picture the same way a journal cover is cleaned", () => {
    const ok = cleanPicture({
      url: "/uploads/a.jpg",
      alt: "A picture",
      focus: "50% 50%",
      caption: "",
      ratio: "21:9",
    });
    expect(ok).toEqual({
      ok: true,
      value: { url: "/uploads/a.jpg", alt: "A picture", focus: "50% 50%", caption: null, ratio: "21:9" },
    });
    expect(cleanPicture({ url: "ftp://x/a.jpg", alt: "", focus: "", caption: "", ratio: "" })).toEqual({
      ok: false,
      field: "cover",
    });
    expect(cleanPicture({ url: "/a.jpg", alt: "", focus: "", caption: "", ratio: "2:1" })).toEqual({
      ok: false,
      field: "coverRatio",
    });
  });

  it("reads a calendar date or an ISO timestamp and refuses the rest", () => {
    expect(cleanDate("2024-03-01")).toEqual(new Date("2024-03-01T00:00:00.000Z"));
    expect(cleanDate("2024-03-01T10:00:00.000Z")).toEqual(new Date("2024-03-01T10:00:00.000Z"));
    expect(cleanDate("")).toBeNull();
    expect(cleanDate(null)).toBeNull();
    expect(cleanDate("01/03/2024")).toBeUndefined();
    expect(cleanDate("2024-13-45")).toBeUndefined();
    expect(cleanDate(20240301)).toBeUndefined();
  });
});
