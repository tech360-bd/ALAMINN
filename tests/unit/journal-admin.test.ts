import { describe, expect, it } from "vitest";
import {
  articleCreateData,
  articleUpdateData,
  caseStudyCreateData,
  caseStudyUpdateData,
  familyPostCreateData,
  familyPostUpdateData,
} from "@/lib/journal/admin";

/** The value of a successful parse; the tests fail loudly on a rejection. */
function value<T>(parsed: { ok: true; value: T } | { ok: false; field: string; message: string }): T {
  if (!parsed.ok) throw new Error(`expected a value, got ${parsed.field}: ${parsed.message}`);
  return parsed.value;
}

describe("articles and journal stories written through the admin console", () => {
  it("starts a new record as a private draft, whatever is missing", () => {
    const data = value(articleCreateData({ title: "A quiet morning", journalSection: "life" }));
    expect(data.status).toBe("draft");
    expect(data.visibility).toBe("private");
    expect(data.slug).toBe("a-quiet-morning");
    expect(data.author).toBe("Al Aminn");
    expect(data.gallery).toBe("[]");
    expect(data.journalSection).toBe("life");
  });

  it("keeps a supplied status and visibility exactly", () => {
    const data = value(
      articleCreateData({
        title: "A quiet morning",
        journalSection: "life",
        status: "published",
        visibility: "unlisted",
      }),
    );
    expect(data.status).toBe("published");
    expect(data.visibility).toBe("unlisted");
  });

  it("never turns a source address into a publication", () => {
    const data = value(
      articleCreateData({
        title: "Curated post",
        journalSection: "social",
        sourceUrl: "https://x.com/alaminn/status/1",
        embedUrl: "https://www.youtube.com/watch?v=abc123XYZ",
      }),
    );
    expect(data.status).toBe("draft");
    expect(data.visibility).toBe("private");
    expect(data.sourceUrl).toBe("https://x.com/alaminn/status/1");
    expect(data.embedUrl).toBe("https://www.youtube-nocookie.com/embed/abc123XYZ");
  });

  it("still requires a category, a summary and a body for an article", () => {
    expect(articleCreateData({ title: "An article" })).toMatchObject({ ok: false, field: "summary" });
    expect(articleCreateData({ title: "An article", summary: "S", body: "B" })).toMatchObject({
      ok: false,
      field: "summary",
    });
    expect(
      articleCreateData({ title: "An article", summary: "S", body: "B", category: "ai-automation" }),
    ).toMatchObject({ ok: true });
    // A journal story needs only a title.
    expect(articleCreateData({ title: "A moment", journalSection: "travel" })).toMatchObject({ ok: true });
  });

  it("refuses unknown kinds, statuses, visibilities and addresses", () => {
    expect(articleCreateData({ title: "T", journalSection: "family" })).toMatchObject({ ok: false, field: "journalSection" });
    expect(articleCreateData({ title: "T", journalSection: "life", status: "live" })).toMatchObject({ ok: false, field: "status" });
    expect(articleCreateData({ title: "T", journalSection: "life", visibility: "hidden" })).toMatchObject({ ok: false, field: "visibility" });
    expect(articleCreateData({ title: "T", journalSection: "life", coverMedia: "javascript:x" })).toMatchObject({ ok: false, field: "cover" });
    expect(articleCreateData({ title: "T", journalSection: "social", sourceUrl: "/local" })).toMatchObject({ ok: false, field: "sourceUrl" });
    expect(articleCreateData({ title: "T", journalSection: "social", embedUrl: "https://evil.example/embed" })).toMatchObject({ ok: false, field: "embedUrl" });
    expect(articleCreateData({ title: "T", journalSection: "life", slug: "Not A Slug" })).toMatchObject({ ok: false, field: "slug" });
    expect(articleCreateData({ title: "" })).toMatchObject({ ok: false, field: "title" });
  });

  it("writes only the keys an update sends", () => {
    const data = value(articleUpdateData({ summary: "New summary" }));
    expect(Object.keys(data)).toEqual(["summary"]);
    expect(data).not.toHaveProperty("status");
    expect(data).not.toHaveProperty("visibility");
  });

  it("lets an update set status and visibility explicitly", () => {
    const data = value(articleUpdateData({ status: "published", visibility: "public" }));
    expect(data).toMatchObject({ status: "published", visibility: "public" });
  });

  it("clears a cover when the update sends an empty one", () => {
    const data = value(
      articleUpdateData({ coverMedia: "", coverAlt: "", coverFocus: "", coverCaption: "", coverRatio: "" }),
    );
    expect(data).toMatchObject({
      coverMedia: null,
      coverAlt: null,
      coverFocus: null,
      coverCaption: null,
      coverRatio: null,
    });
  });
});

describe("case studies written through the admin console", () => {
  it("starts a new case study as a private draft", () => {
    const data = value(caseStudyCreateData({ title: "A study", category: "ai-crm" }));
    expect(data.status).toBe("draft");
    expect(data.visibility).toBe("private");
    expect(data.evidenceStatus).toBe("unverified");
    expect(data.confidentiality).toBe("summary-only");
    expect(data.cover).toEqual({ url: null, alt: null, focus: null, caption: null, ratio: null });
  });

  it("keeps a cover with every part", () => {
    const data = value(
      caseStudyCreateData({
        title: "A study",
        category: "ai-crm",
        coverImage: "/uploads/cover.jpg",
        coverAlt: "A dashboard",
        coverFocus: "50% 30%",
        coverCaption: "The dashboard after the redesign",
        coverRatio: "4:3",
      }),
    );
    expect(data.cover).toEqual({
      url: "/uploads/cover.jpg",
      alt: "A dashboard",
      focus: "50% 30%",
      caption: "The dashboard after the redesign",
      ratio: "4:3",
    });
  });

  it("requires a title and a category, and refuses unknown values", () => {
    expect(caseStudyCreateData({ title: "A study" })).toMatchObject({ ok: false, field: "category" });
    expect(caseStudyCreateData({ category: "ai-crm" })).toMatchObject({ ok: false, field: "title" });
    expect(caseStudyCreateData({ title: "S", category: "ai-crm", confidentiality: "secret" })).toMatchObject({
      ok: false,
      field: "confidentiality",
    });
    expect(caseStudyCreateData({ title: "S", category: "ai-crm", readTime: 0 })).toMatchObject({
      ok: false,
      field: "readTime",
    });
  });

  it("writes only the keys an update sends", () => {
    expect(Object.keys(value(caseStudyUpdateData({ outcome: "New outcome" })))).toEqual(["outcome"]);
  });
});

describe("family stories written through the admin console", () => {
  it("starts a family story as a private draft unless told otherwise", () => {
    const data = value(familyPostCreateData({ title: "A family story" }));
    expect(data.status).toBe("draft");
    expect(data.visibility).toBe("private");
  });

  it("can never approve a family story on creation", () => {
    const data = value(
      familyPostCreateData({
        title: "A family story",
        status: "published",
        visibility: "public",
        ownerApproved: true,
      }),
    );
    // The parser has no field for approval: it is a separate act, so a new
    // story cannot be public however the request is worded.
    expect(data).not.toHaveProperty("ownerApproved");
    expect(data).not.toHaveProperty("approvedAt");
    expect(data).not.toHaveProperty("approvedBy");
  });

  it("keeps an explicit status and visibility", () => {
    const data = value(familyPostCreateData({ title: "A family story", status: "published", visibility: "unlisted" }));
    expect(data.status).toBe("published");
    expect(data.visibility).toBe("unlisted");
  });

  it("never accepts an approval through an update", () => {
    const data = value(familyPostUpdateData({ title: "A family story", ownerApproved: true, approvedBy: "x" }));
    expect(data).toEqual({ title: "A family story" });
  });

  it("refuses a picture address it would not render", () => {
    expect(familyPostCreateData({ title: "T", imageUrl: "javascript:x" })).toMatchObject({ ok: false, field: "imageUrl" });
    expect(familyPostCreateData({ title: "T", imageFocus: "middle" })).toMatchObject({ ok: false, field: "imageFocus" });
    expect(familyPostCreateData({ title: "T", status: "live" })).toMatchObject({ ok: false, field: "status" });
  });

  it("reads a gallery and the picture's focal point and caption", () => {
    const data = value(
      familyPostCreateData({
        title: "T",
        imageUrl: "/uploads/a.jpg",
        imageAlt: "A garden",
        imageFocus: "40% 60%",
        imageCaption: "The garden in June",
        gallery: [{ url: "/uploads/b.jpg", alt: "B" }],
        category: "garden",
        tags: "garden, summer",
      }),
    );
    expect(data).toMatchObject({
      imageUrl: "/uploads/a.jpg",
      imageAlt: "A garden",
      imageFocus: "40% 60%",
      imageCaption: "The garden in June",
      category: "garden",
      tags: "garden, summer",
    });
    expect(JSON.parse(data.gallery)).toEqual([{ url: "/uploads/b.jpg", alt: "B", focus: null }]);
  });
});
