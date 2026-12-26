import { expect, test, type Page } from "@playwright/test";
import { pathPattern } from "../support/regex";

/**
 * What a project address answers, and to whom.
 *
 *   published project      → 200 for everyone
 *   missing project        → 404 for everyone
 *   unpublished project    → 404 for a visitor; an editor may open the preview
 *   private project        → the same 404 as a missing one, and never listed
 *
 * The test creates its own projects through the admin API and deletes them
 * again. Skipped without admin credentials.
 */

const EMAIL = process.env.ADMIN_E2E_EMAIL;
const PASSWORD = process.env.ADMIN_E2E_PASSWORD;

test.skip(
  !EMAIL || !PASSWORD,
  "Set ADMIN_E2E_EMAIL and ADMIN_E2E_PASSWORD to run admin tests.",
);

const STAMP = Date.now();
const SLUG = {
  published: `e2e-route-published-${STAMP}`,
  unpublished: `e2e-route-unpublished-${STAMP}`,
  private: `e2e-route-private-${STAMP}`,
  missing: `e2e-route-missing-${STAMP}`,
};
const NAME = {
  published: `Route check published ${STAMP}`,
  unpublished: `Route check unpublished ${STAMP}`,
  private: `Route check private ${STAMP}`,
};
const SUMMARY = "A project created by the route check.";

async function login(page: Page): Promise<string> {
  await page.goto("/admin/login");
  const origin = new URL(page.url()).origin;
  await page.fill("#email", EMAIL!);
  await page.fill("#password", PASSWORD!);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => url.pathname === "/admin");
  return origin;
}

async function createProject(
  page: Page,
  origin: string,
  body: Record<string, unknown>,
): Promise<string> {
  const response = await page.request.post("/api/v1/admin/projects", {
    headers: { Origin: origin },
    data: { category: "software", shortDescription: SUMMARY, ...body },
  });
  expect(response.status(), `create ${String(body.slug)}`).toBe(201);
  return (await response.json()).data.id as string;
}

async function updateProject(
  page: Page,
  origin: string,
  id: string,
  body: Record<string, unknown>,
) {
  const response = await page.request.put(`/api/v1/admin/projects/${id}`, {
    headers: { Origin: origin },
    data: body,
  });
  expect(response.status(), "update").toBe(200);
}

test("project addresses answer 200 or 404 according to who may see the project", async ({
  page,
  request,
  browser,
}) => {
  const origin = await login(page);
  const ids: string[] = [];

  try {
    ids.push(
      await createProject(page, origin, {
        name: NAME.published,
        slug: SLUG.published,
        status: "active",
        visibility: "public",
        confidentiality: "public",
      }),
    );
    ids.push(
      await createProject(page, origin, {
        name: NAME.unpublished,
        slug: SLUG.unpublished,
        visibility: "private",
      }),
    );
    ids.push(
      await createProject(page, origin, {
        name: NAME.private,
        slug: SLUG.private,
        visibility: "public",
        confidentiality: "private",
      }),
    );

    // ── A visitor ───────────────────────────────────────────────────────
    const published = await request.get(`/projects/${SLUG.published}`);
    expect(published.status(), "published project answers 200").toBe(200);
    const publishedHtml = await published.text();
    expect(publishedHtml).toContain(NAME.published);
    expect(publishedHtml).toContain(`rel="canonical" href="https://alaminn.info/projects/${SLUG.published}"`);
    expect(publishedHtml).toMatch(/<meta name="robots" content="index, follow"\s*\/>/);

    for (const [label, slug] of [
      ["missing", SLUG.missing],
      ["unpublished", SLUG.unpublished],
      ["private", SLUG.private],
    ] as const) {
      const response = await request.get(`/projects/${slug}`, { maxRedirects: 0 });
      expect(response.status(), `${label} project answers 404`).toBe(404);
      expect(response.headers()["x-robots-tag"], `${label} is noindex`).toContain("noindex");
      const html = await response.text();
      // The answer says nothing about the record.
      expect(html).not.toContain(NAME.published);
      expect(html).not.toContain(NAME.unpublished);
      expect(html).not.toContain(NAME.private);
      expect(html).not.toContain(SUMMARY);
      expect(html).not.toContain(`canonical" href="https://alaminn.info/projects/${slug}"`);
      expect(html).toMatch(/404|not found/i);

      const head = await request.head(`/projects/${slug}`, { maxRedirects: 0 });
      expect(head.status(), `${label} project answers 404 to HEAD`).toBe(404);
    }

    // The three hidden answers are the same page. Bodies are compared by
    // shape: per-request randomness is normalized away — generated ids and
    // the per-response CSP nonce that src/proxy.ts stamps into every
    // inline script (as nonce="…" attributes and as escaped
    // \"nonce\":\"…\" in the flight payload). The record itself (name,
    // summary, slug) is asserted absent above, so what remains is purely
    // "does a hidden record change the answer's shape?"
    const normalize404 = (html: string): string => {
      let out = html.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{40,}/gi, "");
      const nonces = new Set<string>();
      for (const m of out.matchAll(/nonce="([^"]+)"/g)) nonces.add(m[1]);
      for (const m of out.matchAll(/nonce\\?"\s*:\s*\\?"([^"\\]+)\\?"/g)) nonces.add(m[1]);
      for (const nonce of nonces) out = out.replaceAll(nonce, "NONCE");
      return out;
    };
    const bodies = await Promise.all(
      [SLUG.missing, SLUG.unpublished, SLUG.private].map((slug) =>
        request.get(`/projects/${slug}`).then((r) => r.text()),
      ),
    );
    const withoutIds = bodies.map(normalize404);
    expect(withoutIds[1], "unpublished answers exactly like missing").toBe(withoutIds[0]);
    expect(withoutIds[2], "private answers exactly like missing").toBe(withoutIds[0]);

    // A visitor cannot ask for the preview.
    expect(
      (await request.get(`/projects/${SLUG.unpublished}?preview=1`, { maxRedirects: 0 })).status(),
      "preview without a session answers 404",
    ).toBe(404);

    // ── Nothing hidden is listed ────────────────────────────────────────
    const listing = await (await request.get("/projects")).text();
    expect(listing).toContain(NAME.published);
    expect(listing).not.toContain(NAME.unpublished);
    expect(listing).not.toContain(NAME.private);

    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain(`/projects/${SLUG.published}`);
    expect(sitemap).not.toContain(SLUG.unpublished);
    expect(sitemap).not.toContain(SLUG.private);
    expect(sitemap).not.toContain(SLUG.missing);

    const api = await (await request.get("/api/v1/public/projects")).json();
    const slugs = (api.data.projects as Array<{ slug: string }>).map((p) => p.slug);
    expect(slugs).toContain(SLUG.published);
    expect(slugs).not.toContain(SLUG.unpublished);
    expect(slugs).not.toContain(SLUG.private);

    const full = await (await request.get("/llms-full.txt")).text();
    expect(full).toContain(NAME.published);
    expect(full).not.toContain(NAME.unpublished);
    expect(full).not.toContain(NAME.private);

    const home = await (await request.get("/")).text();
    expect(home).not.toContain(NAME.unpublished);
    expect(home).not.toContain(NAME.private);

    // ── An editor ───────────────────────────────────────────────────────
    // Without the preview address an editor is a visitor like anyone else.
    expect(
      (await page.request.get(`/projects/${SLUG.unpublished}`, { maxRedirects: 0 })).status(),
      "editor without the preview address answers 404",
    ).toBe(404);

    for (const slug of [SLUG.unpublished, SLUG.private]) {
      const preview = await page.request.get(`/projects/${slug}?preview=1`, { maxRedirects: 0 });
      expect(preview.status(), `editor preview of ${slug} answers 200`).toBe(200);
      const html = await preview.text();
      expect(html).toContain("Preview.");
      expect(html).toContain("Only signed-in editors can see this page.");
      expect(html).toMatch(/<meta name="robots" content="noindex/);
      expect(html).not.toContain(`canonical" href="https://alaminn.info/projects/${slug}"`);
      expect(html).not.toContain("application/ld+json");
    }
    expect(
      (await page.request.get(`/projects/${SLUG.missing}?preview=1`, { maxRedirects: 0 })).status(),
      "preview of a missing project answers 404",
    ).toBe(404);

    // The console still sees every project.
    const admin = await (
      await page.request.get(`/api/v1/admin/projects?q=e2e-route-`)
    ).json();
    const adminSlugs = (admin.data as Array<{ slug: string }>).map((p) => p.slug);
    expect(adminSlugs).toEqual(
      expect.arrayContaining([SLUG.published, SLUG.unpublished, SLUG.private]),
    );

    // ── The answer follows the console ──────────────────────────────────
    await updateProject(page, origin, ids[1], { visibility: "public" });
    const nowPublished = await request.get(`/projects/${SLUG.unpublished}`, { maxRedirects: 0 });
    expect(nowPublished.status(), "published now answers 200").toBe(200);
    expect(await nowPublished.text()).toContain(NAME.unpublished);
    expect(await (await request.get("/sitemap.xml")).text()).toContain(`/projects/${SLUG.unpublished}`);

    await updateProject(page, origin, ids[0], { visibility: "private" });
    expect(
      (await request.get(`/projects/${SLUG.published}`, { maxRedirects: 0 })).status(),
      "unpublished now answers 404",
    ).toBe(404);
    const afterSitemap = await (await request.get("/sitemap.xml")).text();
    expect(afterSitemap).not.toContain(SLUG.published);
    expect(afterSitemap).toContain(SLUG.unpublished);

    // ── A link followed inside the site (client-side navigation) ─────────
    // The router asks for the page as data (`?_rsc=…`). A hidden project
    // answers 404 there as well, with the not-found page and nothing about
    // the record.
    for (const slug of [SLUG.private, SLUG.missing]) {
      const data = await request.get(`/projects/${slug}?_rsc=check`, {
        headers: { RSC: "1" },
        maxRedirects: 0,
      });
      expect(data.status(), `${slug} data answer`).toBe(404);
      const text = await data.text();
      expect(text).toMatch(/404|not found/i);
      expect(text).not.toContain(NAME.private);
      expect(text).not.toContain(NAME.unpublished);
      expect(text).not.toContain(SUMMARY);
    }

    // A public project still opens through the router.
    await page.goto("/projects");
    await page.locator(`a[href="/projects/${SLUG.unpublished}"]`).first().click();
    await expect(page.getByRole("heading", { name: NAME.unpublished, level: 1 })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByRole("heading", { name: "Working systems, not just ideas." })).toBeVisible();

    // A stale page that still links to the private project: following the
    // link inside the site ends on the not-found page, and the record is
    // nowhere on it. A fresh visitor context is used because a service
    // worker takes navigations out of the reach of route interception.
    const visitor = await browser.newContext({
      serviceWorkers: "block",
      viewport: page.viewportSize(),
    });
    try {
      const visitorPage = await visitor.newPage();
      const listingHtml = await (await visitor.request.get("/projects")).text();
      expect(listingHtml, "the listing shows the project that is now public").toContain(
        `/projects/${SLUG.unpublished}`,
      );
      const stale = listingHtml.replaceAll(
        `/projects/${SLUG.unpublished}`,
        `/projects/${SLUG.private}`,
      );
      await visitorPage.route(/\/projects$/, (route) =>
        route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: stale }),
      );
      await visitorPage.goto("/projects");
      await visitorPage.locator(`a[href="/projects/${SLUG.private}"]`).first().click();
      await expect(visitorPage).toHaveURL(pathPattern(`/projects/${SLUG.private}`));
      await expect(visitorPage.getByRole("heading", { name: /not found/i })).toBeVisible();
      await expect(visitorPage.getByText(NAME.private)).toHaveCount(0);
      await expect(visitorPage.getByText(SUMMARY)).toHaveCount(0);
    } finally {
      await visitor.close();
    }
  } finally {
    for (const id of ids) {
      const response = await page.request.delete(`/api/v1/admin/projects/${id}`, {
        headers: { Origin: origin },
      });
      expect(response.status(), "cleanup").toBe(200);
    }
    expect(
      (await request.get(`/projects/${SLUG.published}`, { maxRedirects: 0 })).status(),
      "deleted project answers 404",
    ).toBe(404);
  }
});
