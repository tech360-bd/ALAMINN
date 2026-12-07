import { expect, test } from "@playwright/test";
import { pathPattern } from "../support/regex";

/**
 * Phase 4 SEO surfaces: the RSS feed, llms-full.txt, the feed link, the
 * per-page canonical and share cards, and the sitemap rules. These are
 * public routes, so no credentials are needed.
 */

const STATIC_PAGES = [
  "/about",
  "/case-studies",
  "/ecosystem",
  "/ecosystem/alo-education",
  "/ecosystem/alo-labs",
  "/ecosystem/tech360",
  "/impact",
  "/insights",
  "/legal/privacy",
  "/legal/terms",
  "/media",
  "/projects",
  "/work-with-me",
];

test.describe("feeds and LLM files", () => {
  test("/feed.xml is a well-formed RSS 2.0 feed", async ({ request, page }) => {
    const response = await request.get("/feed.xml");

    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/rss+xml");
    const xml = await response.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain("<channel>");
    expect(xml).toContain('rel="self" type="application/rss+xml"');
    expect(xml.trimEnd().endsWith("</rss>")).toBe(true);

    const wellFormed = await page.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, "application/xml");
      return doc.querySelector("parsererror") === null;
    }, xml);
    expect(wellFormed).toBe(true);
  });

  test("/llms-full.txt carries the public content as plain text", async ({
    request,
  }) => {
    const response = await request.get("/llms-full.txt");

    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/plain");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    const body = await response.text();
    expect(body.startsWith("# ALAMINN — full content")).toBe(true);
    expect(body).toContain("## Site");
    expect(body).toContain("## Core pages");
    expect(body).not.toContain("lastVerifiedBy");
    expect(body.length).toBeLessThanOrEqual(500_000 + 2_000);
  });

  test("/llms.txt links to the full-content file", async ({ request }) => {
    const response = await request.get("/llms.txt");

    expect(response.status()).toBe(200);
    expect(await response.text()).toContain("/llms-full.txt");
  });
});

test.describe("page metadata", () => {
  test("the homepage advertises the feed", async ({ page }) => {
    await page.goto("/");

    const href = await page
      .locator('link[rel="alternate"][type="application/rss+xml"]')
      .first()
      .getAttribute("href");
    expect(href).toMatch(/\/feed\.xml$/);
  });

  for (const path of STATIC_PAGES) {
    test(`${path} has its own canonical and share card`, async ({ page }) => {
      await page.goto(path);

      const canonical = await page
        .locator('link[rel="canonical"]')
        .first()
        .getAttribute("href");
      // The path is data, so it is matched literally: `pathPattern` escapes
      // every pattern character before it becomes a regular expression.
      expect(canonical).toMatch(pathPattern(path));

      const title = (await page.title()).replace(/\s·\sAl Aminn$/, "");
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
        "content",
        title,
      );
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        "content",
        pathPattern(path),
      );
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
        "content",
        "summary_large_image",
      );
    });
  }

  for (const path of [
    "/higher-study/sop-builder",
    "/higher-study/proposal-builder",
    "/ecosystem/alo-education/directory",
  ]) {
    test(`${path} no longer inherits the section title or canonical`, async ({
      page,
    }) => {
      await page.goto(path);

      const canonical = await page
        .locator('link[rel="canonical"]')
        .first()
        .getAttribute("href");
      expect(canonical).toMatch(pathPattern(path));
      const title = await page.title();
      expect(title).not.toMatch(/^Higher Study — Universities/);
      expect(title).not.toMatch(/^Al Aminn — Executive Operations/);
    });
  }
});

test.describe("sitemap", () => {
  test("lists the builders, not the redirect helpers, and does not date the static pages", async ({
    request,
  }) => {
    const response = await request.get("/sitemap.xml");

    expect(response.status()).toBe(200);
    const xml = await response.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => match[1],
    );

    expect(locs).toContain("https://alaminn.info/higher-study/sop-builder");
    expect(locs).toContain(
      "https://alaminn.info/higher-study/proposal-builder",
    );
    for (const route of ["courses", "universities", "research", "resources"]) {
      expect(locs).not.toContain(`https://alaminn.info/higher-study/${route}`);
    }
    expect(new Set(locs).size).toBe(locs.length);

    const about = xml.match(
      /<url>\s*<loc>https:\/\/alaminn\.info\/about<\/loc>([\s\S]*?)<\/url>/,
    );
    expect(about).not.toBeNull();
    expect(about?.[1]).not.toContain("<lastmod>");
  });

  test("every research address it lists is a research project page that answers 200", async ({
    request,
  }) => {
    // `/higher-study/research/<slug>` is the research project page. Research
    // areas have no page of their own, so an area slug listed here answers
    // 404. The list is empty when the instance has no published project.
    const xml = await (await request.get("/sitemap.xml")).text();
    const research = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map((match) => match[1])
      .filter((loc) => loc.includes("/higher-study/research/"));

    for (const loc of research) {
      const path = new URL(loc).pathname;
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
    }
  });
});
