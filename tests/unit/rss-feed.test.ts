// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

interface QueryArgs {
  where?: Record<string, unknown>;
  orderBy?: { publishedAt?: "asc" | "desc" };
  take?: number;
}

const state = vi.hoisted(() => ({
  rows: {} as Record<string, Row[]>,
  calls: {} as Record<string, unknown[]>,
}));

// A stand-in for the database that applies the filter, the order and the
// limit the feed asks for. Without the filter a test could not show that a
// draft, an unlisted row or a private row stays out of the feed: it would
// only show that the feed asked the database to leave it out.
vi.mock("@/lib/db", () => {
  const matches = (row: Row, where: Record<string, unknown> | undefined): boolean => {
    if (!where) return true;
    for (const [field, expected] of Object.entries(where)) {
      const actual = row[field];
      if (expected !== null && typeof expected === "object" && "in" in expected) {
        if (!(expected as { in: unknown[] }).in.includes(actual)) return false;
      } else if (actual !== expected) {
        return false;
      }
    }
    return true;
  };

  const time = (value: unknown): number => {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "string") return new Date(value).getTime() || 0;
    return 0;
  };

  const applyQuery = (rows: Row[], args: QueryArgs): Row[] => {
    let out = rows.filter((row) => matches(row, args?.where));
    if (args?.orderBy?.publishedAt === "desc") {
      out = [...out].sort((a, b) => time(b.publishedAt) - time(a.publishedAt));
    }
    return typeof args?.take === "number" ? out.slice(0, args.take) : out;
  };

  return {
    db: new Proxy(
      {},
      {
        get: (_target, model: string) => ({
          findMany: async (args: QueryArgs) => {
            (state.calls[model] ??= []).push(args);
            // The article table is read twice: professional articles
            // (journalSection "") and journal stories (journalSection in …).
            const rows =
              model === "article" &&
              args?.where?.journalSection &&
              typeof args.where.journalSection === "object"
                ? (state.rows.journalStory ?? [])
                : (state.rows[model] ?? []);
            return applyQuery(rows, args);
          },
        }),
      },
    ),
  };
});

import {
  FEED_ITEM_LIMIT,
  buildRssXml,
  escapeXml,
  generateRssFeed,
  type FeedItem,
} from "@/lib/seo/rss-feed";

/** The address the feed falls back to when nothing is configured. */
const SITE = "https://alaminn.info";

/** What a site can be configured with: production and the CI job's value. */
const CONFIGURED_SITE_URLS = [SITE, "http://localhost:3000"] as const;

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

/** A row the public may read. */
function published(row: Row): Row {
  return { status: "published", visibility: "public", ...row };
}

const article = (row: Row): Row => published({ journalSection: "", ...row });
const story = (row: Row): Row => published(row);
const cms = (row: Row): Row => published({ type: "article", ...row });

const selfLink = (doc: Document): string | null =>
  doc
    .querySelector("channel")
    ?.querySelector("atom\\:link, link[rel='self']")
    ?.getAttribute("href") ?? null;

const texts = (doc: Document, selector: string): (string | null)[] =>
  [...doc.querySelectorAll(selector)].map((node) => node.textContent);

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
    expect(selfLink(doc)).toBe(`${SITE}/feed.xml`);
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
  // The feed is built from the configured site URL, so these tests set it
  // themselves. They give the same result on a laptop and in the CI job,
  // where NEXT_PUBLIC_SITE_URL is http://localhost:3000.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe.each(CONFIGURED_SITE_URLS)(
    "with NEXT_PUBLIC_SITE_URL=%s",
    (configured) => {
      const origin = configured.replace(/\/+$/, "");
      const expected = new URL(configured);

      beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SITE_URL", configured);
        state.rows = {
          article: [
            article({
              title: "Newer",
              slug: "newer",
              summary: "Newer summary",
              tags: "ai",
              publishedAt: new Date("2026-02-01T00:00:00Z"),
            }),
          ],
          journalStory: [
            story({
              title: "A trip",
              slug: "a-trip",
              summary: "Trip summary",
              tags: "journey",
              journalSection: "travel",
              publishedAt: new Date("2026-01-20T00:00:00Z"),
            }),
          ],
          cmsEntry: [
            cms({
              title: "CMS post",
              slug: "cms-post",
              summary: "CMS summary",
              tags: '["crm","sales"]',
              publishedAt: new Date("2026-01-15T00:00:00Z"),
              updatedAt: new Date("2026-01-16T00:00:00Z"),
            }),
          ],
        };
      });

      it("links the channel, the self reference and every item to the configured site", async () => {
        const { body, itemCount } = await generateRssFeed();
        const doc = parse(body);

        // RSS 2.0 structure.
        expect(doc.documentElement.tagName).toBe("rss");
        expect(doc.documentElement.getAttribute("version")).toBe("2.0");
        expect(doc.querySelector("channel")).not.toBeNull();

        // Channel link and self reference.
        const channelLink = doc.querySelector("channel > link")?.textContent;
        expect(channelLink).toBe(`${origin}/`);
        expect(selfLink(doc)).toBe(`${origin}/feed.xml`);
        const self = doc
          .querySelector("channel")
          ?.querySelector("atom\\:link, link[rel='self']");
        expect(self?.getAttribute("rel")).toBe("self");
        expect(self?.getAttribute("type")).toBe("application/rss+xml");

        // Absolute item links on the configured protocol, host and port.
        expect(itemCount).toBe(3);
        const links = texts(doc, "item > link");
        expect(links).toEqual([
          `${origin}/articles/newer`,
          `${origin}/journal/a-trip`,
          `${origin}/content/cms-post`,
        ]);
        for (const href of [channelLink, selfLink(doc), ...links]) {
          expect(href).not.toBeNull();
          const url = new URL(href as string);
          expect(url.protocol).toBe(expected.protocol);
          expect(url.hostname).toBe(expected.hostname);
          expect(url.port).toBe(expected.port);
          expect(url.search).toBe("");
        }
        expect(
          links.map((href) => new URL(href as string).pathname),
        ).toEqual(["/articles/newer", "/journal/a-trip", "/content/cms-post"]);
      });

      it("gives every item a permalink GUID equal to its link, on every build", async () => {
        const first = parse((await generateRssFeed()).body);
        const second = parse((await generateRssFeed()).body);

        for (const doc of [first, second]) {
          const entries = [...doc.querySelectorAll("item")];
          expect(entries).toHaveLength(3);
          for (const entry of entries) {
            const link = entry.querySelector("link")?.textContent;
            const guid = entry.querySelector("guid");
            expect(link?.startsWith(`${origin}/`)).toBe(true);
            expect(guid?.textContent).toBe(link);
            expect(guid?.getAttribute("isPermaLink")).toBe("true");
          }
        }
        // The same rows produce the same links and GUIDs.
        expect(texts(second, "item > link")).toEqual(texts(first, "item > link"));
        expect(texts(second, "item > guid")).toEqual(texts(first, "item > guid"));
      });
    },
  );

  it("falls back to the production address when no site URL is configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    state.rows = {
      article: [
        article({
          title: "Newer",
          slug: "newer",
          summary: "",
          tags: null,
          publishedAt: new Date("2026-02-01T00:00:00Z"),
        }),
      ],
    };

    const doc = parse((await generateRssFeed()).body);

    expect(doc.querySelector("channel > link")?.textContent).toBe(`${SITE}/`);
    expect(selfLink(doc)).toBe(`${SITE}/feed.xml`);
    expect(texts(doc, "item > link")).toEqual([`${SITE}/articles/newer`]);
  });

  it("reads only published rows, newest first, within the limit", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    state.rows = {
      article: [
        article({
          title: "Older",
          slug: "older",
          summary: "Older summary",
          tags: "operations, growth",
          publishedAt: new Date("2026-01-01T00:00:00Z"),
        }),
        article({
          title: "Newer",
          slug: "newer",
          summary: "Newer summary",
          tags: "ai",
          publishedAt: new Date("2026-02-01T00:00:00Z"),
        }),
      ],
      journalStory: [
        story({
          title: "A trip",
          slug: "a-trip",
          summary: "Trip summary",
          tags: "journey",
          journalSection: "travel",
          publishedAt: new Date("2026-01-20T00:00:00Z"),
        }),
      ],
      cmsEntry: [
        cms({
          title: "CMS post",
          slug: "cms-post",
          summary: "CMS summary",
          tags: '["crm","sales"]',
          publishedAt: new Date("2026-01-15T00:00:00Z"),
          updatedAt: new Date("2026-01-16T00:00:00Z"),
        }),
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

  it("includes published, public rows and leaves out drafts, unlisted and private rows", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    const dated = (slug: string) => ({
      title: slug,
      slug,
      summary: "",
      tags: null,
      publishedAt: new Date("2026-02-01T00:00:00Z"),
    });
    state.rows = {
      article: [
        article(dated("public-article")),
        { ...article(dated("draft-article")), status: "draft" },
        { ...article(dated("review-article")), status: "review" },
        { ...article(dated("unlisted-article")), visibility: "unlisted" },
        { ...article(dated("private-article")), visibility: "private" },
      ],
      journalStory: [
        story({ ...dated("public-story"), journalSection: "life" }),
        { ...story({ ...dated("draft-story"), journalSection: "life" }), status: "draft" },
        { ...story({ ...dated("private-story"), journalSection: "life" }), visibility: "private" },
        // A published, public row that is not one of the four journal sections.
        story({ ...dated("other-story"), journalSection: "family" }),
      ],
      cmsEntry: [
        cms(dated("public-cms")),
        { ...cms(dated("draft-cms")), status: "draft" },
        { ...cms(dated("unlisted-cms")), visibility: "unlisted" },
        { ...cms(dated("private-cms")), visibility: "private" },
        // Published and public, but not an article or a post.
        { ...cms(dated("page-cms")), type: "page" },
      ],
    };

    const { body, itemCount } = await generateRssFeed();
    const doc = parse(body);

    expect(itemCount).toBe(3);
    expect(
      [...doc.querySelectorAll("item > link")].map((n) => n.textContent),
    ).toEqual([
      `${SITE}/articles/public-article`,
      `${SITE}/journal/public-story`,
      `${SITE}/content/public-cms`,
    ]);
    for (const hidden of [
      "draft",
      "review",
      "unlisted",
      "private",
      "other-story",
      "page-cms",
    ]) {
      expect(body).not.toContain(hidden);
    }
  });

  it("skips rows without a title, slug or usable date", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    state.rows = {
      article: [
        article({
          title: "   ",
          slug: "blank",
          summary: "x",
          tags: null,
          publishedAt: new Date(),
        }),
        article({
          title: "No slug",
          slug: "",
          summary: "x",
          tags: null,
          publishedAt: new Date(),
        }),
        article({
          title: "Bad date",
          slug: "bad-date",
          summary: "x",
          tags: null,
          publishedAt: "not a date",
        }),
        article({
          title: "Good",
          slug: "good",
          summary: "x",
          tags: null,
          publishedAt: new Date("2026-01-01T00:00:00Z"),
        }),
      ],
      journalStory: [
        story({
          title: "Story without a date",
          slug: "story-no-date",
          summary: "x",
          tags: null,
          journalSection: "life",
          publishedAt: null,
        }),
        story({
          title: "Story",
          slug: "story",
          summary: "x",
          tags: null,
          journalSection: "life",
          publishedAt: new Date("2026-01-03T00:00:00Z"),
        }),
      ],
      cmsEntry: [
        cms({
          title: "No publish date",
          slug: "no-date",
          summary: "x",
          tags: "[]",
          publishedAt: null,
          updatedAt: new Date("2026-01-02T00:00:00Z"),
        }),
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
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    const { body, itemCount } = await generateRssFeed();

    expect(itemCount).toBe(0);
    expect(parse(body).querySelectorAll("item")).toHaveLength(0);
  });

  it("never emits more than the item limit", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    state.rows = {
      article: Array.from({ length: FEED_ITEM_LIMIT + 10 }, (_, i) =>
        article({
          title: `Post ${i}`,
          slug: `post-${i}`,
          summary: "",
          tags: null,
          publishedAt: new Date(2026, 0, 1, 0, i),
        }),
      ),
      cmsEntry: [],
    };

    const { body, itemCount } = await generateRssFeed();

    expect(itemCount).toBe(FEED_ITEM_LIMIT);
    expect(parse(body).querySelectorAll("item")).toHaveLength(FEED_ITEM_LIMIT);
  });
});
