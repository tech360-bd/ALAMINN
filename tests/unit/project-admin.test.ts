import { describe, expect, it } from "vitest";
import { parseProjectCreate, parseProjectUpdate } from "@/lib/projects/admin";
import { parseProjectGallery } from "@/lib/projects/fields";

const REQUIRED = {
  name: "Example Project",
  slug: "example-project",
  category: "software",
  shortDescription: "A short description.",
};

function data(parsed: ReturnType<typeof parseProjectCreate>) {
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.data;
}

describe("project admin writers", () => {
  describe("create", () => {
    it("requires the four identifying fields", () => {
      for (const key of Object.keys(REQUIRED) as Array<keyof typeof REQUIRED>) {
        const body: Record<string, unknown> = { ...REQUIRED, [key]: "" };
        const parsed = parseProjectCreate(body);
        expect(parsed.ok).toBe(false);
        if (!parsed.ok) expect(parsed.fields).toContain(key);
      }
      expect(parseProjectCreate({ ...REQUIRED, slug: "Not A Slug" })).toMatchObject({
        ok: false,
        fields: ["slug"],
      });
      expect(parseProjectCreate({ ...REQUIRED, category: "rocket" })).toMatchObject({
        ok: false,
        fields: ["category"],
      });
    });

    it("keeps the console's defaults for a new project", () => {
      expect(data(parseProjectCreate(REQUIRED))).toEqual({
        ...REQUIRED,
        fullDescription: "",
        status: "planned",
        visibility: "public",
        featured: false,
        evidenceStatus: "unverified",
        confidentiality: "public",
        subtitle: null,
        technologies: null,
        approvedRole: null,
        objectives: null,
        businessProblem: null,
        solution: null,
        architecture: null,
        modules: null,
        workflows: null,
        outputs: null,
        outcomes: null,
        challenges: null,
        roadmap: null,
        responsibilities: null,
        approvedUrl: null,
        startDate: null,
        endDate: null,
        coverMedia: null,
        coverAlt: null,
        coverFocus: null,
        coverCaption: null,
        coverRatio: null,
        heroImage: null,
        heroAlt: null,
        heroFocus: null,
        heroCaption: null,
        heroRatio: null,
        heroMobileImage: null,
        heroMobileAlt: null,
        galleryItems: "[]",
      });
    });

    it("accepts a full case study with pictures", () => {
      const parsed = parseProjectCreate({
        ...REQUIRED,
        subtitle: "  A subtitle  ",
        fullDescription: "The overview.",
        status: "active",
        visibility: "private",
        featured: true,
        evidenceStatus: "under-review",
        confidentiality: "summary-only",
        approvedUrl: "https://example.com",
        startDate: "2024-01-15",
        objectives: "Do the thing.",
        modules: "[implemented] Core — the first module",
        technologies: "Next.js, Prisma",
        coverMedia: "/uploads/cover.jpg",
        coverAlt: "A cover",
        coverFocus: "50% 20%",
        coverCaption: "The cover",
        coverRatio: "4:3",
        heroImage: "/uploads/hero.jpg",
        heroMobileImage: "/uploads/hero-phone.jpg",
        heroMobileAlt: "The hero on a phone",
        galleryItems: [{ url: "/uploads/demo.png", alt: "A demo", placement: "demo" }],
      });
      const value = data(parsed);
      expect(value).toMatchObject({
        subtitle: "A subtitle",
        status: "active",
        visibility: "private",
        featured: true,
        evidenceStatus: "under-review",
        confidentiality: "summary-only",
        approvedUrl: "https://example.com",
        startDate: new Date("2024-01-15T00:00:00.000Z"),
        objectives: "Do the thing.",
        modules: "[implemented] Core — the first module",
        coverMedia: "/uploads/cover.jpg",
        coverFocus: "50% 20%",
        coverRatio: "4:3",
        heroMobileImage: "/uploads/hero-phone.jpg",
        heroMobileAlt: "The hero on a phone",
      });
      // Absent hero details are null, not carried over from the cover.
      expect(value.heroAlt).toBeNull();
      expect(parseProjectGallery(value.galleryItems as string)).toEqual([
        {
          url: "/uploads/demo.png",
          alt: "A demo",
          focus: null,
          caption: null,
          credit: null,
          mobileUrl: null,
          placement: "demo",
        },
      ]);
    });

    it("refuses values outside the lists and addresses the site will not render", () => {
      const parsed = parseProjectCreate({
        ...REQUIRED,
        status: "launched",
        visibility: "unlisted",
        evidenceStatus: "maybe",
        confidentiality: "secret",
        approvedUrl: "http://example.com",
        coverMedia: "javascript:alert(1)",
        heroFocus: "top",
        coverRatio: "2:1",
        startDate: "yesterday",
        galleryItems: [{ alt: "no address" }],
      });
      expect(parsed.ok).toBe(false);
      if (parsed.ok) return;
      expect(parsed.fields.sort()).toEqual(
        [
          "approvedUrl",
          "coverMedia",
          "coverRatio",
          "confidentiality",
          "evidenceStatus",
          "galleryItems",
          "heroFocus",
          "startDate",
          "status",
          "visibility",
        ].sort(),
      );
    });
  });

  describe("update", () => {
    it("writes only the keys the request sent", () => {
      const parsed = parseProjectUpdate({ subtitle: "New subtitle", status: "connected" });
      expect(data(parsed)).toEqual({ subtitle: "New subtitle", status: "connected" });
    });

    it("returns nothing for an empty body", () => {
      expect(data(parseProjectUpdate({}))).toEqual({});
      expect(data(parseProjectUpdate({ id: "x", createdAt: "y" }))).toEqual({});
    });

    it("clears an optional field with an empty value and refuses to blank a required one", () => {
      expect(data(parseProjectUpdate({ subtitle: "", approvedRole: "  " }))).toEqual({
        subtitle: null,
        approvedRole: null,
      });
      expect(data(parseProjectUpdate({ fullDescription: "" }))).toEqual({ fullDescription: "" });
      for (const key of ["name", "slug", "category", "shortDescription"]) {
        expect(parseProjectUpdate({ [key]: "   " })).toMatchObject({ ok: false, fields: [key] });
      }
    });

    it("changes a cover without touching the rest of the cover's details", () => {
      expect(data(parseProjectUpdate({ coverMedia: "/uploads/new.jpg" }))).toEqual({
        coverMedia: "/uploads/new.jpg",
      });
      expect(data(parseProjectUpdate({ coverMedia: "" }))).toEqual({ coverMedia: null });
    });

    it("rejects a value of the wrong type instead of coercing it", () => {
      expect(parseProjectUpdate({ featured: "yes" })).toMatchObject({ ok: false, fields: ["featured"] });
      expect(parseProjectUpdate({ name: 42 })).toMatchObject({ ok: false, fields: ["name"] });
      expect(parseProjectUpdate({ status: null })).toMatchObject({ ok: false, fields: ["status"] });
      expect(parseProjectUpdate({ objectives: "x".repeat(20_001) })).toMatchObject({
        ok: false,
        fields: ["objectives"],
      });
    });
  });
});
