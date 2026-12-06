import { describe, expect, it } from "vitest";
import {
  FIELD_LIMITS,
  cleanCover,
  cleanEmbedUrl,
  cleanGallery,
  cleanHttpsUrl,
  cleanReadingMinutes,
  cleanSlug,
  cleanText,
  cleanUrl,
  slugFromTitle,
} from "@/lib/journal/fields";

describe("journal field rules", () => {
  it("trims text and refuses what is not text or is too long", () => {
    expect(cleanText("  hello  ", 10)).toBe("hello");
    expect(cleanText("x".repeat(11), 10)).toBeNull();
    expect(cleanText(42, 10)).toBeNull();
  });

  it("accepts a site path or an https address for a picture", () => {
    expect(cleanUrl("/uploads/a.jpg")).toBe("/uploads/a.jpg");
    expect(cleanUrl("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
    expect(cleanUrl("")).toBeNull();
    expect(cleanUrl(null)).toBeNull();
    expect(cleanUrl("//evil.example/a.jpg")).toBeUndefined();
    expect(cleanUrl("javascript:alert(1)")).toBeUndefined();
    expect(cleanUrl("http://example.com/a.jpg")).toBeUndefined();
    expect(cleanUrl("data:image/png;base64,AAAA")).toBeUndefined();
  });

  it("requires an absolute https address for a source link", () => {
    expect(cleanHttpsUrl("https://x.com/p/1")).toBe("https://x.com/p/1");
    expect(cleanHttpsUrl("/journal/a")).toBeUndefined();
    expect(cleanHttpsUrl(null)).toBeNull();
  });

  it("accepts only official embed addresses", () => {
    expect(cleanEmbedUrl("https://www.youtube.com/watch?v=abc123XYZ")).toBe(
      "https://www.youtube-nocookie.com/embed/abc123XYZ",
    );
    expect(cleanEmbedUrl("https://youtu.be/abc123XYZ")).toBe(
      "https://www.youtube-nocookie.com/embed/abc123XYZ",
    );
    expect(cleanEmbedUrl("https://player.vimeo.com/video/12345")).toBe(
      "https://player.vimeo.com/video/12345",
    );
    expect(cleanEmbedUrl("https://www.instagram.com/p/ABC123/embed")).toBe(
      "https://www.instagram.com/p/ABC123/embed",
    );
    expect(cleanEmbedUrl("https://platform.twitter.com/embed/Tweet.html?id=1")).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=1",
    );
    // A normal page on a provider's site is not an embed address.
    expect(cleanEmbedUrl("https://www.youtube.com/watch?v=short")).toBeUndefined();
    expect(cleanEmbedUrl("https://www.youtube.com/@channel")).toBeUndefined();
    expect(cleanEmbedUrl("https://evil.example/embed/x")).toBeUndefined();
    expect(cleanEmbedUrl("http://www.youtube.com/embed/abc123")).toBeUndefined();
    expect(cleanEmbedUrl("<iframe src='https://www.youtube.com/embed/x'></iframe>")).toBeUndefined();
    expect(cleanEmbedUrl("")).toBeNull();
  });

  it("keeps a cover with no picture valid and checks every part", () => {
    expect(cleanCover({ url: null, alt: null, focus: null, caption: null, ratio: null })).toEqual({
      ok: true,
      value: { url: null, alt: null, focus: null, caption: null, ratio: null },
    });
    expect(
      cleanCover({ url: "/uploads/a.jpg", alt: "A desk", focus: "50% 20%", caption: "Caption", ratio: "4:3" }),
    ).toEqual({
      ok: true,
      value: { url: "/uploads/a.jpg", alt: "A desk", focus: "50% 20%", caption: "Caption", ratio: "4:3" },
    });
    expect(cleanCover({ url: "javascript:x", alt: null, focus: null, caption: null, ratio: null })).toMatchObject({
      ok: false,
      field: "cover",
    });
    expect(cleanCover({ url: null, alt: "x".repeat(FIELD_LIMITS.alt + 1), focus: null, caption: null, ratio: null })).toMatchObject({
      ok: false,
      field: "coverAlt",
    });
    expect(cleanCover({ url: null, alt: null, focus: "middle", caption: null, ratio: null })).toMatchObject({
      ok: false,
      field: "coverFocus",
    });
    expect(cleanCover({ url: null, alt: null, focus: null, caption: null, ratio: "2:1" })).toMatchObject({
      ok: false,
      field: "coverRatio",
    });
  });

  it("reads a gallery from an array or a JSON string", () => {
    expect(cleanGallery(undefined)).toEqual({ ok: true, value: "[]" });
    expect(cleanGallery([{ url: "/uploads/a.jpg", alt: "A" }])).toEqual({
      ok: true,
      value: JSON.stringify([{ url: "/uploads/a.jpg", alt: "A", focus: null }]),
    });
    expect(cleanGallery([{ url: "/uploads/a.jpg" }])).toEqual({
      ok: true,
      value: JSON.stringify([{ url: "/uploads/a.jpg", alt: "", focus: null }]),
    });
    expect(cleanGallery('[{"url":"/a","alt":"B","focus":"10% 10%"}]')).toEqual({
      ok: true,
      value: JSON.stringify([{ url: "/a", alt: "B", focus: "10% 10%" }]),
    });
    expect(cleanGallery("nope")).toMatchObject({ ok: false, field: "gallery" });
    expect(cleanGallery([{ url: "javascript:x" }])).toMatchObject({ ok: false, field: "gallery" });
    expect(cleanGallery([{ alt: "no address" }])).toMatchObject({ ok: false, field: "gallery" });
    expect(cleanGallery(new Array(FIELD_LIMITS.galleryItems + 1).fill({ url: "/a" }))).toMatchObject({
      ok: false,
      field: "gallery",
    });
  });

  it("makes and checks slugs", () => {
    expect(cleanSlug("My-Story-1")).toBe("my-story-1");
    expect(cleanSlug("my story")).toBeNull();
    expect(slugFromTitle("A Trip to Cox's Bazar!")).toBe("a-trip-to-cox-s-bazar");
    expect(slugFromTitle("   ")).toBe("");
  });

  it("bounds the reading time", () => {
    expect(cleanReadingMinutes(7, 5)).toBe(7);
    expect(cleanReadingMinutes("x", 5)).toBe(5);
    expect(cleanReadingMinutes(0, 5)).toBe(5);
    expect(cleanReadingMinutes(FIELD_LIMITS.readingMinutes + 1, 5)).toBe(5);
  });
});
