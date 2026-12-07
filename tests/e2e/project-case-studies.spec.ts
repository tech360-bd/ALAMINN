import { expect, test } from "@playwright/test";
import { pathPattern } from "../support/regex";

/**
 * Every project card leads to a case study.
 *
 * The public projects page and the project pages need no credentials, so
 * this runs against any instance, in each project's own viewport. The test
 * reads the project addresses from the page itself, so it holds whatever
 * projects the instance has.
 */

async function scrollThrough(page: import("@playwright/test").Page) {
  await page.evaluate(async () => {
    const end = document.body.scrollHeight;
    for (let y = 0; y <= end; y += 500) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
}

test("every project card opens a case study with its parts and pictures", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/projects");
  const hrefs = await page
    .locator('a[href^="/projects/"]')
    .evaluateAll((links) => [
      ...new Set(links.map((link) => link.getAttribute("href") ?? "")),
    ]);
  expect(hrefs.length, "project cards on the projects page").toBeGreaterThan(0);

  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), `${href} answers 200`).toBe(200);

    // The first part: the hero, with the project's name and status.
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();

    // The sidebar names the parts that have been written; each one exists.
    const toc = page.getByRole("navigation", { name: "On this page" });
    await expect(toc).toBeVisible();
    const ids = await toc
      .locator("a")
      .evaluateAll((links) => links.map((link) => (link.getAttribute("href") ?? "").replace("#", "")));
    expect(ids, `${href} lists its parts`).toContain("outcomes");
    for (const id of ids) {
      await expect(page.locator(`#${id}`), `${href} #${id}`).toHaveCount(1);
    }

    // A part that has not been written is named as not published, never faked.
    const published = await toc.locator("a").count();
    const pendingBlock = page.locator('section[aria-labelledby="case-study-pending"]');
    const pending = await pendingBlock.locator("li").count();
    if (pending > 0) {
      await expect(pendingBlock.getByRole("heading", { name: "Not published yet" })).toBeVisible();
    }
    expect(published + pending, `${href} accounts for every part`).toBe(11);

    // Pictures: a description for screen readers, and really loaded.
    await scrollThrough(page);
    const images = page.locator("article img");
    const count = await images.count();
    for (let i = 0; i < count; i++) {
      const image = images.nth(i);
      const alt = await image.getAttribute("alt");
      expect(alt?.trim().length, `${href} image ${i} alt`).toBeGreaterThan(0);
      await expect
        .poll(
          () => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
          { message: `${href} image ${i} loaded`, timeout: 15000 },
        )
        .toBe(true);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${href} has no horizontal overflow`).toBeLessThanOrEqual(0);
  }

  expect(errors, "no page errors").toEqual([]);
});

test("the homepage project panel links to the project's case study", async ({ page }) => {
  await page.goto("/");
  const panel = page.locator("#projects");
  await panel.scrollIntoViewIfNeeded();

  const link = panel.getByRole("link", { name: /Read the case study/i }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/projects\/.+/);
  if (!href) throw new Error("the case-study link has no href");

  await link.click();
  // The href is data from the page, so it is matched literally.
  await expect(page).toHaveURL(pathPattern(href));
  await expect(page.locator("h1")).toBeVisible();
});

test("a picture that cannot load leaves a quiet placeholder, never a broken image", async ({ page }) => {
  await page.goto("/projects");
  const href = await page.locator('a[href^="/projects/"]').first().getAttribute("href");
  expect(href, "a project to open").toBeTruthy();

  // The picture fails before the page's own JavaScript has loaded, which is
  // the case a plain error handler misses.
  await page.route("**/projects/**", (route) =>
    route.request().resourceType() === "image" ? route.abort() : route.continue(),
  );
  const response = await page.goto(href!);
  expect(response?.status(), `${href} still answers 200`).toBe(200);

  const figures = page.locator("article figure");
  const count = await figures.count();
  expect(count, "picture frames on the page").toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const figure = figures.nth(i);
    // Pictures below the fold load lazily. A picture that is never requested
    // never fails, so bring each frame into view and let its picture fail.
    await figure.scrollIntoViewIfNeeded();
    const placeholder = figure.locator('[role="img"]');
    await expect(placeholder, `frame ${i} shows the placeholder`).toBeVisible();
    // The frame keeps its size, so nothing on the page jumps.
    const box = await figure.boundingBox();
    expect(box?.height, `frame ${i} keeps its height`).toBeGreaterThan(100);
    // The broken image element is gone, and the description is still announced.
    expect(await figure.locator("img").count(), `frame ${i} has no broken image`).toBe(0);
    const label = await placeholder.getAttribute("aria-label");
    expect(label?.trim().length, `frame ${i} keeps its description`).toBeGreaterThan(0);
  }
  await expect(page.getByText("Picture unavailable").first()).toBeVisible();

  // The page itself is unaffected.
  await expect(page.locator("h1")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
});
