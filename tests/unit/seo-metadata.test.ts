import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FACEBOOK_URL } from "@/lib/site-data";
import {
  DEFAULT_SHARE_IMAGE,
  RSS_FEED,
  SITE_URL,
  absoluteMediaUrl,
  shareMetadata,
  withShareCard,
} from "@/lib/seo/page-metadata";
import { JsonLd } from "@/components/site/json-ld";
import type { ArticleItem } from "@/components/site/sections/insights";

const state = vi.hoisted(() => ({
  rows: {
    article: [
      { slug: "first-post", publishedAt: new Date("2026-01-03T00:00:00Z") },
    ],
    cmsEntry: [
      { slug: "about-alo", updatedAt: new Date("2026-01-02T00:00:00Z") },
    ],
  } as Record<string, unknown[]>,
}));

vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        findMany: async () => state.rows[model] ?? [],
      }),
    },
  ),
}));

import sitemap from "@/app/sitemap";

const article: ArticleItem = {
  id: "a1",
  slug: "first-post",
  title: "First post",
  summary: "Summary",
  body: "Body",
  category: "executive-leadership",
  tags: "operations, growth",
  author: "Al Aminn",
  readingMinutes: 4,
  verificationStatus: "verified",
  publishedAt: new Date("2026-01-03T00:00:00Z"),
  updatedAt: new Date("2026-01-04T00:00:00Z"),
  featured: false,
};

function homepageSchemas(articles: ArticleItem[] = []) {
  const html = renderToStaticMarkup(
    createElement(JsonLd, { articles, projects: [], resources: [] }),
  );
  return [
    ...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g),
  ].map((m) => JSON.parse(m[1]) as Record<string, unknown>);
}

describe("shareMetadata", () => {
  it("sets a page canonical and a complete Open Graph / Twitter card", () => {
    const meta = shareMetadata({
      title: "First post",
      description: "Summary",
      path: "/articles/first-post",
      type: "article",
      publishedTime: new Date("2026-01-03T00:00:00Z"),
      modifiedTime: "2026-01-04T00:00:00Z",
      authors: ["Al Aminn"],
    });

    expect(meta.alternates).toEqual({
      canonical: "/articles/first-post",
      types: RSS_FEED,
    });
    expect(meta.openGraph).toMatchObject({
      title: "First post",
      description: "Summary",
      url: "/articles/first-post",
      siteName: "Alaminn.info",
      type: "article",
      locale: "en_US",
      publishedTime: "2026-01-03T00:00:00.000Z",
      modifiedTime: "2026-01-04T00:00:00.000Z",
      authors: ["Al Aminn"],
      images: [
        {
          url: DEFAULT_SHARE_IMAGE,
          width: 1280,
          height: 1280,
          alt: "Portrait of Al Aminn",
        },
      ],
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "First post",
      description: "Summary",
      images: [DEFAULT_SHARE_IMAGE],
    });
  });

  it("uses the page's own cover image when it has one", () => {
    const meta = shareMetadata({
      title: "T",
      description: "D",
      path: "projects/demo",
      image: "/brand/cover.jpg",
    });

    expect(meta.alternates).toEqual({
      canonical: "/projects/demo",
      types: RSS_FEED,
    });
    expect(meta.openGraph).toMatchObject({
      type: "website",
      url: "/projects/demo",
      images: [{ url: `${SITE_URL}/brand/cover.jpg`, alt: "T" }],
    });
    expect(meta.twitter).toMatchObject({
      images: [`${SITE_URL}/brand/cover.jpg`],
    });
    expect(meta.openGraph).not.toHaveProperty("publishedTime");
  });

  it("falls back to the portrait for images that are not web URLs", () => {
    for (const image of [
      "",
      null,
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
    ]) {
      const meta = shareMetadata({
        title: "T",
        description: "D",
        path: "/x",
        image,
      });
      expect(meta.twitter).toMatchObject({ images: [DEFAULT_SHARE_IMAGE] });
    }
  });
});

describe("absoluteMediaUrl", () => {
  it("resolves site-relative and absolute http(s) URLs", () => {
    expect(absoluteMediaUrl("/brand/a.jpg")).toBe(`${SITE_URL}/brand/a.jpg`);
    expect(absoluteMediaUrl("https://cdn.example.com/a.jpg")).toBe(
      "https://cdn.example.com/a.jpg",
    );
    expect(absoluteMediaUrl("//cdn.example.com/a.jpg")).toBe(
      "https://cdn.example.com/a.jpg",
    );
  });

  it("rejects missing values and non-web schemes", () => {
    for (const value of [
      null,
      undefined,
      "",
      "javascript:alert(1)",
      "data:text/html,x",
    ]) {
      expect(absoluteMediaUrl(value)).toBeNull();
    }
  });
});

describe("sitemap", () => {
  it("lists the real pages and not the routes that only redirect", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain(`${SITE_URL}/`);
    expect(urls).toContain(`${SITE_URL}/about`);
    expect(urls).toContain(`${SITE_URL}/insights`);
    expect(urls).toContain(`${SITE_URL}/work-with-me`);
    expect(urls).toContain(`${SITE_URL}/community`);
    expect(urls).toContain(`${SITE_URL}/articles/first-post`);
    expect(urls).toContain(`${SITE_URL}/content/about-alo`);

    expect(urls).toContain(`${SITE_URL}/higher-study/sop-builder`);
    expect(urls).toContain(`${SITE_URL}/higher-study/proposal-builder`);

    expect(urls).not.toContain(`${SITE_URL}/articles`);
    expect(urls).not.toContain(`${SITE_URL}/contact`);
    expect(urls).not.toContain(`${SITE_URL}/expertise`);
    for (const route of ["courses", "universities", "research", "resources"]) {
      expect(urls).not.toContain(`${SITE_URL}/higher-study/${route}`);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("does not claim a modification date for the hand-written pages", async () => {
    const entries = await sitemap();
    const staticEntry = entries.find(
      (entry) => entry.url === `${SITE_URL}/about`,
    );
    const dynamicEntry = entries.find(
      (entry) => entry.url === `${SITE_URL}/articles/first-post`,
    );

    expect(staticEntry?.lastModified).toBeUndefined();
    expect(dynamicEntry?.lastModified).toEqual(
      new Date("2026-01-03T00:00:00Z"),
    );
  });
});

describe("withShareCard", () => {
  it("gives a page with only a title and description its own canonical and card", () => {
    const meta = withShareCard(
      { title: "About & Expertise", description: "Professional profile." },
      "/about",
    );

    expect(meta.title).toBe("About & Expertise");
    expect(meta.alternates?.canonical).toBe("/about");
    expect(meta.alternates?.types).toEqual(RSS_FEED);
    expect(meta.openGraph).toMatchObject({
      title: "About & Expertise",
      description: "Professional profile.",
      url: "/about",
      siteName: "Alaminn.info",
      type: "website",
    });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
  });

  it("keeps the page's own canonical and adds the feed link", () => {
    const meta = withShareCard(
      {
        title: "Case Studies",
        description: "Evidence-controlled case studies.",
        alternates: { canonical: "/case-studies" },
      },
      "/case-studies",
    );

    expect(meta.alternates?.canonical).toBe("/case-studies");
    expect(meta.alternates?.types).toEqual(RSS_FEED);
  });

  it("does not replace an Open Graph block the page already defines", () => {
    const own = { title: "Own card", description: "Own description." };
    const meta = withShareCard(
      { title: "Page", description: "Page description.", openGraph: own },
      "/page",
    );

    expect(meta.openGraph).toBe(own);
  });

  it("reads the text of a template title", () => {
    const meta = withShareCard(
      { title: { default: "Fallback title", template: "%s · Al Aminn" } },
      "/page",
    );

    expect(meta.openGraph).toMatchObject({
      title: "Fallback title",
      description: "",
    });
  });

  it("falls back to the site name when the page has no usable title", () => {
    const meta = withShareCard({}, "/page");

    expect(meta.title).toBeUndefined();
    expect(meta.openGraph).toMatchObject({ title: "Alaminn.info" });
  });
});

describe("root layout", () => {
  const layout = readFileSync("src/app/layout.tsx", "utf8");

  it("gives every page a self-referencing canonical instead of the homepage", () => {
    expect(layout).toContain('canonical: "./"');
    expect(layout).not.toMatch(/canonical:\s*"\/"/);
  });

  it("leaves structured data to the pages that describe themselves", () => {
    expect(layout).not.toContain("application/ld+json");
  });
});

describe("app routes", () => {
  const routes = [
    "console",
    "dashboard",
    "login",
    "settings",
    "community/sign-in",
    "community/settings",
    "community/groups/[groupId]",
    "newsletter/unsubscribe",
    "reports",
  ];

  it.each(routes)("keeps /%s out of search results", (route) => {
    const source = readFileSync(`src/app/${route}/layout.tsx`, "utf8");
    expect(source).toMatch(/robots:\s*\{\s*index:\s*false/);
  });
});

describe("homepage JSON-LD", () => {
  it("links the Person and Organization to the verified Facebook profile", () => {
    const schemas = homepageSchemas();
    const person = schemas.find((s) => s["@type"] === "Person");
    const organization = schemas.find((s) => s["@type"] === "Organization");

    expect(person?.sameAs).toEqual([FACEBOOK_URL]);
    expect(organization?.sameAs).toEqual([FACEBOOK_URL]);
  });

  it("uses an image that exists and points articles at their own page", () => {
    const schemas = homepageSchemas([article]);
    const person = schemas.find((s) => s["@type"] === "Person");
    const articleSchema = schemas.find((s) => s.headline === "First post");

    expect(person?.image).toBe(`${SITE_URL}/brand/portrait.jpg`);
    expect(JSON.stringify(schemas)).not.toContain("al-aminn-profile.jpg");
    expect(articleSchema?.url).toBe(`${SITE_URL}/articles/first-post`);
    expect(articleSchema?.mainEntityOfPage).toEqual({
      "@type": "WebPage",
      "@id": `${SITE_URL}/articles/first-post`,
    });
  });
});
