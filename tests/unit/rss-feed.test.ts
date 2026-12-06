// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  calls: {} as Record<string, unknown[]>,
}));

vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        findMany: async (args: { where?: { journalSection?: unknown } }) => {
          (state.calls[model] ??= []).push(args);
          // The article table is read twice: professional articles
          // (journalSection "") and journal stories (journalSection in …).
          if (
            model === "article" &&
            args?.where?.journalSection &&
            typeof args.where.journalSection === "object"
          ) {
            return state.rows.journalStory ?? [];
          }
          return state.rows[model] ?? [];
        },
      }),
    },
  ),
}));

import {
  FEED_ITEM_LIMIT,
  buildRssXml,
  escapeXml,
  generateRssFeed,
  type FeedItem,
} from "@/lib/seo/rss-feed";

const SITE = "https://alaminn.info";

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  return doc;
}

function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "First post",
    path: "/articles/first-post",
    description: "A summary.",
    date: new Date("2026-01-03T00:00:00Z"),
    categories: ["operations"],
    ...overrides,
  };
}

beforeEach(() => {
  state.rows = {};
  state.calls = {};
});

describe("escapeXml", () => {
  it("escapes the five XML entities", () => {
    expect(escapeXml(`Tom & Jerry <b>"x"</b> 'y'`)).toBe(
      "Tom &amp; Jerry &lt;b&gt;&quot;x&quot;&lt;/b&gt; &apos;y&apos;",
    );
  });

  it("drops control characters that XML 1.0 forbids", () => {
    expect(escapeXml("a\u0000b\u0008c\u000Bd\u001Fe\u007F")).toBe(
      "abcde\u007F",
    );
  });
});

describe("buildRssXml", () => {
  it("produces a well-formed channel with a self link and one item", () => {
    const doc = parse(buildRssXml({ siteUrl: SITE, items: [item()] }));
    const channel = doc.querySelector("channel");

    expect(doc.documentElement.tagName).toBe("rss");
    expect(doc.documentElement.getAttribute("version")).toBe("2.0");
    expect(channel?.querySelector("title")?.textContent).toBe(
      "Alaminn.info — Insights",
    );
    expect(channel?.querySelector("link")?.textContent).toBe(`${SITE}/`);
    expect(channel?.querySelector("language")?.textContent).toBe("en");
    expect(
      channel
        ?.querySelector("atom\\:link, link[rel='self']")
        ?.getAttribute("href"),
    ).toBe(`${SITE}/feed.xml`);
    expect(channel?.querySelector("lastBuildDate")?.textContent).toBe(
      "Sat, 03 Jan 2026 00:00:00 GMT",
    );

    const entries = doc.querySelectorAll("item");
    expect(entries).toHaveLength(1);
    expect(entries[0].querySelector("title")?.textContent).toBe("First post");
    expect(entries[0].querySelector("link")?.textContent).toBe(
      `${SITE}/articles/first-post`,
    );
    expect(entries[0].querySelector("guid")?.textContent).toBe(
      `${SITE}/articles/first-post`,
    );
    expect(entries[0].querySelector("guid")?.getAttribute("isPermaLink")).toBe(
      "true",
    );
    expect(entries[0].querySelector("pubDate")?.textContent).toBe(
      "Sat, 03 Jan 2026 00:00:00 GMT",
    );
    expect(entries[0].querySelector("description")?.textContent).toBe(
      "A summary.",
    );
    expect(entries[0].querySelector("category")?.textContent).toBe(
      "operations",
    );
  });

  it("keeps markup in the data as text", () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      items: [
        item({ title: `</title><script>alert("x")</script>&`, categories: [] }),
      ],
    });

    expect(xml).not.toContain("<script>");
    const doc = parse(xml);
    expect(doc.querySelector("item > title")?.textContent).toBe(
      `</title><script>alert("x")</script>&`,
    );
    expect(doc.querySelector("item > category")).toBeNull();
  });

  it("is a valid empty feed when there is nothing published", () => {
    const doc = parse(buildRssXml({ siteUrl: SITE, items: [] }));

    expect(doc.querySelectorAll("item")).toHaveLength(0);
    expect(doc.querySelector("lastBuildDate")).toBeNull();
  });

  it("uses the newest item date as lastBuildDate, keeps the given order and tolerates a trailing slash", () => {
    const doc = parse(
      buildRssXml({
        siteUrl: `${SITE}/`,
        items: [
          item({ date: new Date("2026-01-03T00:00:00Z") }),
          item({
            path: "/articles/newer",
            date: new Date("2026-02-01T00:00:00Z"),
          }),
        ],
      }),
    );

    expect(doc.querySelector("lastBuildDate")?.textContent).toBe(
      "Sun, 01 Feb 2026 00:00:00 GMT",
    );
    expect(
      [...doc.querySelectorAll("item > link")].map((n) => n.textContent),
    ).toEqual([`${SITE}/articles/first-post`, `${SITE}/articles/newer`]);
    expect(doc.querySelector("channel > link")?.textContent).toBe(`${SITE}/`);
  });
});

describe("generateRssFeed", () => {
  it("reads only published rows, newest first, within the limit", async () => {
    state.rows = {
      article: [
        {
          title: "Older",
          slug: "older",
          summary: "Older summary",
          tags: "operations, growth",
          publishedAt: new Date("2026-01-01T00:00:00Z"),
        },
        {
          title: "Newer",
          slug: "newer",
          summary: "Newer summary",
          tags: "ai",
          publishedAt: new Date("2026-02-01T00:00:00Z"),
        },
      ],
      journalStory: [
        {
          title: "A trip",
          slug: "a-trip",
          summary: "Trip summary",
          tags: "journey",
          journalSection: "travel",
          publishedAt: new Date("2026-01-20T00:00:00Z"),
        },
      ],
      cmsEntry: [
        {
          title: "CMS post",
          slug: "cms-post",
          summary: "CMS summary",
          tags: '["crm","sales"]',
          publishedAt: new Date("2026-01-15T00:00:00Z"),
          updatedAt: new Date("2026-01-16T00:00:00Z"),
        },
      ],
    };

    const { body, itemCount } = await generateRssFeed();
    const doc = parse(body);

    expect(itemCount).toBe(4);
    expect(
      [...doc.querySelectorAll("item > title")].map((n) => n.textContent),
    ).toEqual(["Newer", "A trip", "CMS post", "Older"]);
    expect(
      [...doc.querySelectorAll("item > link")].map((n) => n.textContent),
    ).toEqual([
      `${SITE}/articles/newer`,
      `${SITE}/journal/a-trip`,
      `${SITE}/content/cms-post`,
      `${SITE}/articles/older`,
    ]);
    expect(
      [...doc.querySelectorAll("item > category")].map((n) => n.textContent),
    ).toEqual([
      "ai",
      "Travel Story",
      "journey",
      "crm",
      "sales",
      "operations",
      "growth",
    ]);

    // Professional articles: published, public, not a journal story.
    expect(state.calls.article[0]).toMatchObject({
      where: { status: "published", visibility: "public", journalSection: "" },
      orderBy: { publishedAt: "desc" },
      take: FEED_ITEM_LIMIT,
    });
    // Journal stories: published, public, in one of the four sections.
    expect(state.calls.article[1]).toMatchObject({
      where: {
        status: "published",
        visibility: "public",
        journalSection: { in: ["life", "travel", "social", "research"] },
      },
      orderBy: { publishedAt: "desc" },
      take: FEED_ITEM_LIMIT,
    });
    expect(state.calls.cmsEntry[0]).toMatchObject({
      where: {
        status: "published",
        visibility: "public",
        type: { in: ["article", "post"] },
      },
      take: FEED_ITEM_LIMIT,
    });
  });

  it("skips rows without a title, slug or usable date", async () => {
    state.rows = {
      article: [
        {
          title: "   ",
          slug: "blank",
          summary: "x",
          tags: null,
          publishedAt: new Date(),
        },
        {
          title: "No slug",
          slug: "",
          summary: "x",
          tags: null,
          publishedAt: new Date(),
        },
        {
          title: "Bad date",
          slug: "bad-date",
          summary: "x",
          tags: null,
          publishedAt: "not a date",
        },
        {
          title: "Good",
          slug: "good",
          summary: "x",
          tags: null,
          publishedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
      journalStory: [
        {
          title: "Story without a date",
          slug: "story-no-date",
          summary: "x",
          tags: null,
          journalSection: "life",
          publishedAt: null,
        },
        {
          title: "Story",
          slug: "story",
          summary: "x",
          tags: null,
          journalSection: "life",
          publishedAt: new Date("2026-01-03T00:00:00Z"),
        },
      ],
      cmsEntry: [
        {
          title: "No publish date",
          slug: "no-date",
          summary: "x",
          tags: "[]",
          publishedAt: null,
          updatedAt: new Date("2026-01-02T00:00:00Z"),
        },
      ],
    };

    const { body, itemCount } = await generateRssFeed();
    const doc = parse(body);

    expect(itemCount).toBe(3);
    expect(
      [...doc.querySelectorAll("item > title")].map((n) => n.textContent),
    ).toEqual(["Story", "No publish date", "Good"]);
  });

  it("returns an empty feed when the database has nothing published", async () => {
    const { body, itemCount } = await generateRssFeed();

    expect(itemCount).toBe(0);
    expect(parse(body).querySelectorAll("item")).toHaveLength(0);
  });

  it("never emits more than the item limit", async () => {
    state.rows = {
      article: Array.from({ length: FEED_ITEM_LIMIT + 10 }, (_, i) => ({
        title: `Post ${i}`,
        slug: `post-${i}`,
        summary: "",
        tags: null,
        publishedAt: new Date(2026, 0, 1, 0, i),
      })),
      cmsEntry: [],
    };

    const { body, itemCount } = await generateRssFeed();

    expect(itemCount).toBe(FEED_ITEM_LIMIT);
    expect(parse(body).querySelectorAll("item")).toHaveLength(FEED_ITEM_LIMIT);
  });
});
