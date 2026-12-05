import { describe, expect, it } from "vitest";

import { generateHashtags, PLATFORM_LIMITS } from "@/lib/social/hashtags";
import {
  UtmError,
  buildUtmUrl,
  normaliseUtmValue,
} from "@/lib/seo/utm-builder";
import { ALT_MAX_CHARS, auditAltText, checkAltText } from "@/lib/seo/alt-text";
import { KEYWORD_MAX_CHARS, checkKeyword } from "@/lib/seo/keyword-check";

describe("generateHashtags", () => {
  const draft = {
    title: "Higher Study in the UK",
    body: "Higher study planning for UK universities. Higher study needs early planning.",
  };

  it("suggests phrases and words from the draft, weighted towards the title", () => {
    const result = generateHashtags({ ...draft, platform: "linkedin" });

    expect(result.hashtags).toContain("#HigherStudy");
    expect(result.hashtags).toContain("#uk");
    expect(result.hashtags).toContain("#planning");
    expect(result.hashtags).not.toContain("#the");
    expect(result.hashtags).not.toContain("#for");
    expect(result.hashtags.length).toBeLessThanOrEqual(
      PLATFORM_LIMITS.linkedin.max,
    );
    expect(result.notes[0]).toMatch(/Recommended for LinkedIn/);
  });

  it("ranks the title phrase first", () => {
    const result = generateHashtags({
      ...draft,
      platform: "instagram",
      limit: 2,
    });

    expect(result.hashtags).toEqual(["#HigherStudy", "#uk"]);
  });

  it("needs the title or a repetition: one-off body words and phrases are left out", () => {
    const result = generateHashtags({
      title: "Operations",
      body: "Sales growth strategy for teams.",
      platform: "linkedin",
    });

    expect(result.hashtags).toEqual(["#operations"]);
  });

  it("does not build a phrase across words that were not adjacent", () => {
    const result = generateHashtags({
      title: "Higher Study in the UK",
      body: "Planning for UK universities.",
      platform: "linkedin",
    });

    expect(result.hashtags).not.toContain("#StudyUk");
    expect(result.hashtags).toContain("#HigherStudy");
  });

  it("does not repeat a tag the author already typed", () => {
    const result = generateHashtags({
      title: "Higher Study in the UK",
      body: "Planning for UK universities. #UK #HigherStudy",
      platform: "instagram",
    });

    expect(result.hashtags).not.toContain("#uk");
    expect(result.hashtags).not.toContain("#HigherStudy");
    expect(result.alreadyPresent).toEqual(["#uk", "#higherstudy"]);
  });

  it("respects the platform limit and caps an override at 30", () => {
    const many = {
      title: "Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India",
      body: "",
      platform: "x" as const,
    };
    expect(generateHashtags(many).hashtags).toHaveLength(PLATFORM_LIMITS.x.max);
    expect(
      generateHashtags({ ...many, platform: "linkedin", limit: 500 }).hashtags
        .length,
    ).toBeLessThanOrEqual(30);
    expect(
      generateHashtags({ ...many, platform: "linkedin", limit: 0 }).hashtags,
    ).toHaveLength(1);
  });

  it("keeps short domain terms and drops numbers and filler", () => {
    const result = generateHashtags({
      title: "AI and SEO in 2026: a post about the new thing",
      body: "",
      platform: "linkedin",
    });

    expect(result.hashtags).toContain("#ai");
    expect(result.hashtags).toContain("#seo");
    expect(result.hashtags).not.toContain("#2026");
    expect(result.hashtags).not.toContain("#post");
    expect(result.hashtags).not.toContain("#new");
  });

  it("returns nothing for an empty draft, with a reason", () => {
    const result = generateHashtags({
      title: "the and for",
      body: "",
      platform: "linkedin",
    });

    expect(result.hashtags).toEqual([]);
    expect(result.notes[0]).toMatch(/No distinctive words/);
  });

  it("is deterministic", () => {
    const a = generateHashtags({ ...draft, platform: "instagram" });
    const b = generateHashtags({ ...draft, platform: "instagram" });

    expect(a).toEqual(b);
  });

  it("rejects an unsupported platform and an over-long draft", () => {
    expect(() =>
      generateHashtags({ title: "x", platform: "myspace" as never }),
    ).toThrow(/platform/);
    expect(() =>
      generateHashtags({ title: "x".repeat(6_000), platform: "x" }),
    ).toThrow(/too long/);
  });
});

describe("normaliseUtmValue", () => {
  it("lower-cases, hyphenates spaces and strips everything else", () => {
    expect(normaliseUtmValue("  Spring Sale 2026! ")).toBe("spring-sale-2026");
    expect(normaliseUtmValue("LinkedIn")).toBe("linkedin");
    expect(normaliseUtmValue("a--b")).toBe("a-b");
    expect(normaliseUtmValue("--lead--")).toBe("lead");
    expect(normaliseUtmValue("a_b.c")).toBe("a_b.c");
    expect(normaliseUtmValue("   ")).toBe("");
  });

  it("caps the value at 100 characters", () => {
    expect(normaliseUtmValue("x".repeat(150))).toHaveLength(100);
  });
});

describe("buildUtmUrl", () => {
  const base = {
    source: "LinkedIn",
    medium: "social",
    campaign: "Spring 2026",
  };

  it("tags a site-relative path", () => {
    const result = buildUtmUrl({ url: "/about", ...base });

    expect(result.url).toBe(
      "https://alaminn.info/about?utm_source=linkedin&utm_medium=social&utm_campaign=spring-2026",
    );
    expect(result.params).toEqual({
      utm_source: "linkedin",
      utm_medium: "social",
      utm_campaign: "spring-2026",
    });
    expect(result.notes).toContain(
      "Values were lower-cased and spaces became hyphens.",
    );
  });

  it("keeps other query parameters and the fragment, and replaces old UTM values", () => {
    const result = buildUtmUrl({
      url: "https://www.alaminn.info/higher-study?utm_source=old&ref=partner#courses",
      ...base,
      content: "carousel",
      term: "study abroad",
    });

    const url = new URL(result.url);
    expect(url.searchParams.getAll("utm_source")).toEqual(["linkedin"]);
    expect(url.searchParams.get("ref")).toBe("partner");
    expect(url.searchParams.get("utm_content")).toBe("carousel");
    expect(url.searchParams.get("utm_term")).toBe("study-abroad");
    expect(url.hash).toBe("#courses");
    expect(result.notes).toContain(
      "UTM parameters already on the link were replaced, not duplicated.",
    );
  });

  it("omits empty optional values", () => {
    const result = buildUtmUrl({
      url: "/about",
      ...base,
      content: "  ",
      term: "",
    });

    expect(result.url).not.toContain("utm_content");
    expect(result.url).not.toContain("utm_term");
  });

  it("accepts the site's subdomains and warns about http", () => {
    expect(
      buildUtmUrl({ url: "https://app.alaminn.info/x", ...base }).url,
    ).toContain("app.alaminn.info");
    expect(
      buildUtmUrl({ url: "http://alaminn.info/x", ...base }).notes,
    ).toContain("This is an http:// link. Use https:// for public links.");
  });

  it("refuses links that leave the site", () => {
    expect(() =>
      buildUtmUrl({ url: "https://example.com/x", ...base }),
    ).toThrow(UtmError);
    expect(() => buildUtmUrl({ url: "//evil.example/x", ...base })).toThrow(
      UtmError,
    );
    expect(() => buildUtmUrl({ url: "javascript:alert(1)", ...base })).toThrow(
      UtmError,
    );
    expect(() =>
      buildUtmUrl({ url: "https://alaminn.info.evil.example/x", ...base }),
    ).toThrow(UtmError);
    expect(() =>
      buildUtmUrl({ url: "/about\r\nSet-Cookie: x", ...base }),
    ).toThrow(UtmError);
    expect(() => buildUtmUrl({ url: "", ...base })).toThrow(UtmError);
  });

  it("requires source, medium and campaign", () => {
    expect(() =>
      buildUtmUrl({
        url: "/about",
        source: "",
        medium: "social",
        campaign: "x",
      }),
    ).toThrow(/source is required/);
    expect(() =>
      buildUtmUrl({ url: "/about", source: "x", medium: "!!", campaign: "x" }),
    ).toThrow(/medium is required/);
    expect(() =>
      buildUtmUrl({
        url: "/about",
        source: "x",
        medium: "social",
        campaign: " ",
      }),
    ).toThrow(/campaign is required/);
  });
});

describe("checkAltText", () => {
  it("passes a plain description", () => {
    expect(
      checkAltText("Al Aminn speaking at a university partnership meeting"),
    ).toEqual({
      status: "pass",
      issues: [],
    });
  });

  it("fails on missing alt text and passes an explicitly decorative image", () => {
    expect(checkAltText(null).status).toBe("fail");
    expect(checkAltText("   ").issues[0]).toMatch(/Missing alt text/);
    expect(checkAltText("", { decorative: true }).status).toBe("pass");
    expect(checkAltText("A portrait", { decorative: true }).status).toBe(
      "warn",
    );
  });

  it("warns about a redundant opening", () => {
    const result = checkAltText("Image of Al Aminn at a desk");

    expect(result.status).toBe("warn");
    expect(result.issues[0]).toMatch(/image of/);
  });

  it("fails when the alt text is a file name", () => {
    expect(checkAltText("portrait.jpg").status).toBe("fail");
    expect(checkAltText("portrait", { filename: "portrait.jpg" }).status).toBe(
      "fail",
    );
    expect(
      checkAltText("Al Aminn portrait", { filename: "portrait.jpg" }).status,
    ).toBe("pass");
  });

  it("warns about length, capitals, very short text and repetition", () => {
    expect(
      checkAltText(
        "x"
          .repeat(ALT_MAX_CHARS + 1)
          .replace(/x/g, "word ")
          .trim(),
      ).issues[0],
    ).toMatch(/Keep alt text under 125/);
    expect(checkAltText("img").issues[0]).toMatch(/Very short/);
    expect(
      checkAltText("AL AMINN AT A UNIVERSITY PARTNERSHIP MEETING").issues[0],
    ).toMatch(/capitals/);
    expect(
      checkAltText("study study study study study abroad").issues[0],
    ).toMatch(/stuffing/);
  });

  it("fails a long token with no spaces", () => {
    expect(checkAltText("portrait_final_v2_highres_edited").status).toBe(
      "fail",
    );
  });
});

describe("auditAltText", () => {
  it("counts each status and lists the rows needing attention first", () => {
    const summary = auditAltText([
      {
        id: "1",
        filename: "good.jpg",
        url: "/u/good.jpg",
        altText: "Al Aminn at a partnership meeting",
      },
      {
        id: "2",
        filename: "missing.png",
        url: "/u/missing.png",
        altText: null,
      },
      {
        id: "3",
        filename: "weak.webp",
        url: "/u/weak.webp",
        altText: "Photo of a desk",
      },
      {
        id: "4",
        filename: "also-missing.png",
        url: "/u/also-missing.png",
        altText: "",
      },
    ]);

    expect(summary.total).toBe(4);
    expect(summary.pass).toBe(1);
    expect(summary.warn).toBe(1);
    expect(summary.fail).toBe(2);
    expect(summary.rows.map((r) => r.id)).toEqual(["4", "2", "3", "1"]);
    expect(summary.rows[0].issues[0]).toMatch(/Missing alt text/);
  });
});

describe("checkKeyword", () => {
  const phrase = "higher study";
  const page = (parts: {
    title: string;
    description: string;
    h1: string;
    body: string;
    h2?: string;
  }) =>
    `<!doctype html><html><head><title>${parts.title}</title><meta name="description" content="${parts.description}"></head><body><h1>${parts.h1}</h1><p>${parts.body}</p>${parts.h2 ? `<h2>${parts.h2}</h2>` : ""}</body></html>`;

  it("passes every check on a page written around the phrase", () => {
    const filler =
      "Students compare course options, entry requirements, tuition costs, scholarship deadlines and visa timelines before they apply to any programme abroad. ";
    const body = `Choosing a ${phrase} destination starts with the course. ${filler.repeat(12)} This ${phrase} guide covers universities, ${phrase} scholarships and the ${phrase} application timeline for students who plan a ${phrase} application early.`;
    const result = checkKeyword(
      page({
        title: "Higher Study in the UK — a planning guide",
        description:
          "How to plan a higher study application: universities, scholarships and timelines.",
        h1: "Higher Study in the UK",
        body,
        h2: "Higher study planning steps",
      }),
      "/higher-study",
      phrase,
    );

    expect(result.checks.map((c) => c.status)).toEqual(Array(7).fill("pass"));
    expect(result.score).toBe(100);
    // Five in the copy, one in the H1 and one in the H2.
    expect(result.occurrences).toBe(7);
    expect(result.density).toBeGreaterThan(0.5);
    expect(result.density).toBeLessThan(3);
    expect(result.checks.find((c) => c.id === "keyword-density")?.detail).toMatch(
      /7 occurrences in \d+ words/,
    );
    expect(result.summary).toMatch(/not a ranking prediction/);
  });

  it("fails the title and the body when the phrase is absent", () => {
    const result = checkKeyword(
      page({
        title: "About the platform",
        description: "Who we are and what we do.",
        h1: "About us",
        body: "We build operating systems for education businesses and teams.",
      }),
      "/about",
      phrase,
    );

    const status = Object.fromEntries(
      result.checks.map((c) => [c.id, c.status]),
    );
    expect(status).toEqual({
      "keyword-title": "fail",
      "keyword-description": "warn",
      "keyword-h1": "warn",
      "keyword-lead": "warn",
      "keyword-url": "warn",
      "keyword-headings": "warn",
      "keyword-density": "fail",
    });
    expect(result.occurrences).toBe(0);
    expect(result.score).toBeLessThan(50);
  });

  it("matches the phrase across punctuation and case", () => {
    const result = checkKeyword(
      page({
        title: "Higher-Study planning",
        description: "A higher  study guide.",
        h1: "Higher Study",
        body: "A Higher-Study checklist for applicants.",
      }),
      "/higher-study",
      phrase,
    );

    expect(result.checks.find((c) => c.id === "keyword-title")?.status).toBe(
      "pass",
    );
    expect(
      result.checks.find((c) => c.id === "keyword-description")?.status,
    ).toBe("pass");
    // The H1 and the paragraph both count.
    expect(result.occurrences).toBe(2);
  });

  it("reports a missing H1 and a missing description", () => {
    const html =
      "<html><head><title>Higher study</title></head><body><p>Higher study guide.</p></body></html>";
    const result = checkKeyword(html, "/higher-study", phrase);
    const status = Object.fromEntries(
      result.checks.map((c) => [c.id, c.status]),
    );

    expect(status["keyword-h1"]).toBe("fail");
    expect(status["keyword-description"]).toBe("fail");
    expect(result.checks.find((c) => c.id === "keyword-h1")?.detail).toBe(
      "The page has no H1.",
    );
  });

  it("warns when the phrase is repeated too often", () => {
    const body =
      Array.from({ length: 12 }, () => "higher study").join(" ") + " guide";
    const result = checkKeyword(
      page({
        title: "Higher study",
        description: "Higher study guide.",
        h1: "Higher study",
        body,
      }),
      "/higher-study",
      phrase,
    );

    expect(result.density).toBeGreaterThan(3);
    expect(result.checks.find((c) => c.id === "keyword-density")?.status).toBe(
      "warn",
    );
    expect(
      result.checks.find((c) => c.id === "keyword-density")?.detail,
    ).toMatch(/repetition/);
  });

  it("ignores script and style content", () => {
    const html =
      "<html><head><title>About</title><meta name='description' content='About us'></head><body><h1>About</h1><p>Our team.</p><script>var higher study = 'higher study';</script><style>.higher study { content: 'higher study'; }</style></body></html>";
    const result = checkKeyword(html, "/about", phrase);

    expect(result.occurrences).toBe(0);
  });

  it("does not throw on a malformed percent escape in the path", () => {
    const result = checkKeyword(
      "<html><head><title>x</title></head><body><p>x</p></body></html>",
      "/%E0%A4%A",
      phrase,
    );

    expect(result.checks.find((c) => c.id === "keyword-url")?.detail).toBe(
      "URL: /%E0%A4%A",
    );
  });

  it("rejects an empty or over-long phrase", () => {
    expect(() => checkKeyword("<html></html>", "/", "   ")).toThrow(
      /Enter a keyword/,
    );
    expect(() =>
      checkKeyword("<html></html>", "/", "x".repeat(KEYWORD_MAX_CHARS + 1)),
    ).toThrow(/under 80/);
  });
});
