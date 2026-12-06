import { describe, expect, it } from "vitest";
import {
  ARTICLE_STATUSES,
  COVER_RATIOS,
  FAMILY_POST_STATUSES,
  JOURNAL_SECTIONS,
  KIND_LABEL,
  PUBLIC_ARTICLE_WHERE,
  PUBLIC_CASE_STUDY_WHERE,
  PUBLIC_CMS_WHERE,
  PUBLIC_FAMILY_POST_WHERE,
  REACHABLE_ARTICLE_WHERE,
  REACHABLE_CASE_STUDY_WHERE,
  REACHABLE_CMS_WHERE,
  REACHABLE_FAMILY_POST_WHERE,
  VISIBILITIES,
  articlePath,
  isListed,
  isReachable,
  isVisibility,
  kindLabel,
  kindOf,
  mostRestrictive,
  normalizeArticleStatus,
  normalizeCoverRatio,
  normalizeFamilyPostStatus,
  normalizeFocus,
  normalizeJournalSection,
  normalizeVisibility,
  parseGallery,
  parseTags,
  serializeGallery,
  strictest,
} from "@/lib/journal/visibility";

describe("journal visibility", () => {
  it("knows exactly three visibilities", () => {
    expect([...VISIBILITIES]).toEqual(["public", "unlisted", "private"]);
    expect(isVisibility("public")).toBe(true);
    expect(isVisibility("hidden")).toBe(false);
    expect(isVisibility(undefined)).toBe(false);
  });

  it("falls back to the given default for anything unknown", () => {
    expect(normalizeVisibility("unlisted")).toBe("unlisted");
    expect(normalizeVisibility("PUBLIC")).toBe("public");
    expect(normalizeVisibility("secret", "private")).toBe("private");
    expect(normalizeVisibility(null)).toBe("public");
  });

  it("separates what is reachable from what may be listed", () => {
    expect(isReachable("public")).toBe(true);
    expect(isReachable("unlisted")).toBe(true);
    expect(isReachable("private")).toBe(false);
    expect(isListed("public")).toBe(true);
    expect(isListed("unlisted")).toBe(false);
    expect(isListed("private")).toBe(false);
  });

  it("takes the stricter of two visibilities", () => {
    expect(mostRestrictive("public", "unlisted")).toBe("unlisted");
    expect(mostRestrictive("unlisted", "public")).toBe("unlisted");
    expect(mostRestrictive("unlisted", "private")).toBe("private");
    expect(mostRestrictive("private", "public")).toBe("private");
    expect(strictest([])).toBeNull();
    expect(strictest(["public", "unlisted", "public"])).toBe("unlisted");
  });

  it("lists only published, public records", () => {
    expect(PUBLIC_ARTICLE_WHERE).toEqual({ status: "published", visibility: "public" });
    expect(PUBLIC_CASE_STUDY_WHERE).toEqual({ status: "published", visibility: "public" });
    expect(PUBLIC_CMS_WHERE).toEqual({ status: "published", visibility: "public" });
    expect(PUBLIC_FAMILY_POST_WHERE).toEqual({
      status: "published",
      visibility: "public",
      ownerApproved: true,
      visible: true,
    });
  });

  it("lets an unlisted record be opened but never a private one", () => {
    for (const where of [
      REACHABLE_ARTICLE_WHERE,
      REACHABLE_CASE_STUDY_WHERE,
      REACHABLE_CMS_WHERE,
      REACHABLE_FAMILY_POST_WHERE,
    ]) {
      expect(where.status).toBe("published");
      expect(where.visibility).toEqual({ in: ["public", "unlisted"] });
      expect((where.visibility as { in: string[] }).in).not.toContain("private");
    }
    expect(REACHABLE_FAMILY_POST_WHERE.ownerApproved).toBe(true);
  });

  it("normalizes statuses to known values", () => {
    expect([...ARTICLE_STATUSES]).toContain("published");
    expect(normalizeArticleStatus("published")).toBe("published");
    expect(normalizeArticleStatus("live")).toBe("draft");
    expect(normalizeFamilyPostStatus("archived")).toBe("archived");
    // The fallback only applies to values outside the list.
    expect(normalizeFamilyPostStatus("published", "draft")).toBe("published");
    expect(normalizeFamilyPostStatus("live", "draft")).toBe("draft");
    expect([...FAMILY_POST_STATUSES]).toEqual(["draft", "published", "archived"]);
  });
});

describe("journal kinds", () => {
  it("maps an empty section to an article and a known section to a story", () => {
    expect([...JOURNAL_SECTIONS]).toEqual(["life", "travel", "social", "research"]);
    expect(kindOf("")).toBe("article");
    expect(kindOf(null)).toBe("article");
    expect(kindOf("travel")).toBe("travel");
    expect(kindOf("family")).toBe("article");
    expect(normalizeJournalSection("family")).toBe("");
    expect(kindLabel("social")).toBe(KIND_LABEL.social);
  });

  it("gives every kind one public address", () => {
    expect(articlePath({ slug: "a b", journalSection: "" })).toBe("/articles/a%20b");
    expect(articlePath({ slug: "trip", journalSection: "travel" })).toBe("/journal/trip");
  });
});

describe("cover frames, focal points and galleries", () => {
  it("knows the six frames and defaults to 16:10", () => {
    expect([...COVER_RATIOS]).toEqual(["16:10", "4:3", "1:1", "3:4", "9:16", "21:9"]);
    expect(normalizeCoverRatio("4:3")).toBe("4:3");
    expect(normalizeCoverRatio("2:1")).toBe("16:10");
    expect(normalizeCoverRatio(null)).toBe("16:10");
  });

  it("accepts a focal point inside the picture only", () => {
    expect(normalizeFocus("50% 20%")).toBe("50% 20%");
    expect(normalizeFocus(" 0% 100% ")).toBe("0% 100%");
    expect(normalizeFocus("120% 50%")).toBeNull();
    expect(normalizeFocus("50 50")).toBeNull();
    expect(normalizeFocus(50)).toBeNull();
  });

  it("reads a stored gallery and ignores malformed entries", () => {
    expect(parseGallery(null)).toEqual([]);
    expect(parseGallery("not json")).toEqual([]);
    expect(parseGallery('{"url":"/a"}')).toEqual([]);
    expect(parseGallery('[{"url":"/a","alt":"A","focus":"10% 20%"},{"url":"/b"},{"alt":"x"},null]')).toEqual([
      { url: "/a", alt: "A", focus: "10% 20%" },
      { url: "/b", alt: "", focus: null },
    ]);
    expect(parseGallery(serializeGallery([{ url: "/a", alt: "", focus: null }]))).toEqual([
      { url: "/a", alt: "", focus: null },
    ]);
  });

  it("reads comma separated tags without empties or duplicates", () => {
    expect(parseTags(" travel , life, Travel ,, ")).toEqual(["travel", "life"]);
    expect(parseTags(null)).toEqual([]);
  });
});
