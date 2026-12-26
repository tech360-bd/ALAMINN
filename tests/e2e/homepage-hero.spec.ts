import { expect, test, type Page } from "@playwright/test";

/**
 * Block 1 — Hero. The public homepage needs no credentials, so these tests
 * run against any instance. Layout is checked at five widths inside each
 * project, which covers desktop, tablet and mobile in one suite.
 *
 * The hero is deliberately plain: headline, supporting line, two actions
 * and a trust bar. The operating model that used to crowd the hero now
 * lives in its own flat section (`#operating-model`) further down.
 */

const WIDTHS = [360, 390, 768, 1024, 1440];
const HEADLINE =
  "Transforming Strategy Into Scalable Operations & AI Systems.";
const DOMAINS = [
  "Operations",
  "Sales",
  "Education",
  "Partnerships",
  "AI",
  "CRM",
  "Marketing",
  "Teams",
];
const WITHDRAWN = [
  /trusted executive platform/i,
  /\b8 nodes\b/i,
  /signals?\s*active/i,
  /ai[ -]governed/i,
];
/**
 * Controls that float over the page body. The theme picker used to be one of
 * them; it now lives in the header (see below), so it is not listed here.
 */
const CHROME = [
  "button[aria-label='Open search (Cmd+K)']",
  "button[aria-label='Open live support']",
];

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.locator("#home")).toBeVisible();
  await expect(page.locator("#home h1")).toBeVisible();
}

const heightFor = (width: number) => (width >= 1024 ? 900 : 844);

test("states the promise, offers two actions and shows the operating model", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await openHome(page);

  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText(HEADLINE);

  const hero = page.locator("#home");
  await expect(
    hero.getByRole("link", { name: "Schedule a Meeting" }),
  ).toHaveAttribute("href", "#contact");
  await expect(
    hero.getByRole("link", { name: "Explore Impact & Work" }),
  ).toHaveAttribute("href", "#impact");
  await expect(hero).toContainText("Executive Operations");
  await expect(hero).toContainText("Bangladesh-Based · Global Reach");
  await expect(hero).toContainText("8 Expertise Modules");
  await expect(hero).toContainText("AI & CRM Systems");
  await expect(hero).toContainText("UK/Global Higher Ed");

  // The operating model is its own flat section further down the page.
  const model = page.locator("#operating-model");
  await expect(model).toContainText("Operating Model");
  await expect(model).toContainText("Complexity");
  await expect(model).toContainText("Clarity");
  await expect(model).toContainText("Al Aminn");
  await expect(model.locator("ul > li")).toHaveCount(8);
  for (const domain of DOMAINS) {
    await expect(model.locator("li", { hasText: domain }).first()).toBeVisible();
  }

  const body = await page.locator("body").innerText();
  for (const pattern of WITHDRAWN) {
    expect(body, `homepage must not publish ${pattern}`).not.toMatch(pattern);
  }
  expect(errors).toEqual([]);
});

test("keeps every action and label inside the viewport at every width", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  await openHome(page);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: heightFor(width) });
    await page.evaluate(() => window.scrollTo(0, 0));

    const report = await page.evaluate(() => {
      const viewport = window.innerWidth;
      const section = document.querySelector("#home")!.getBoundingClientRect();
      const selectors = ["h1", "[data-hero-chrome] a", "#home [data-hero-trust] li"];
      const outside = [
        ...document.querySelectorAll(selectors.join(",")),
      ].flatMap((element) => {
        const rect = element.getBoundingClientRect();
        const clipped =
          rect.left < 0 ||
          rect.right > viewport ||
          rect.left < section.left ||
          rect.right > section.right;
        return clipped
          ? [
              `${element.className || element.tagName}: ${Math.round(rect.left)}..${Math.round(rect.right)}`,
            ]
          : [];
      });
      return {
        overflow: document.documentElement.scrollWidth - viewport,
        outside,
      };
    });

    expect(
      report.overflow,
      `horizontal overflow at ${width}px`,
    ).toBeLessThanOrEqual(0);
    expect(
      report.outside,
      `elements outside the viewport at ${width}px`,
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("the theme picker lives in the header, not over the page", async ({ page }) => {
  await openHome(page);

  // Below lg the header's action cluster collapses into the drawer, so open
  // it first. Either way the control must be reachable from the header.
  // Test the viewport rather than the menu's visibility: the locator can
  // resolve before hydration, when nothing is visible yet.
  const viewportWidth = page.viewportSize()?.width ?? 0;
  if (viewportWidth < 1024) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(
      page.getByRole("dialog").or(page.getByRole("button", { name: "Close menu" })),
    ).toBeVisible();
  }

  // One copy is in the DOM for each breakpoint and CSS hides the other, so
  // match the rendered one rather than the first in document order. It is a
  // single icon button that toggles light/dark.
  const theme = page
    .getByRole("button", { name: /Switch to (dark|light) theme/ })
    .filter({ visible: true });
  await expect(theme).toHaveCount(1);
  await expect(theme).toBeVisible();

  // It belongs to the fixed header box, so scrolling content passes beneath
  // it the way it passes beneath any other header control.
  const inHeader = await theme.evaluate(
    (element) => !!element.closest("header"),
  );
  expect(inHeader, "the theme picker is header chrome").toBe(true);

  // And it must not be pinned over the page body on its own.
  const position = await theme.evaluate(
    (element) => getComputedStyle(element.closest("[data-theme-host]") ?? element).position,
  );
  expect(position).not.toBe("fixed");

  // Never a second floating copy over the page body.
  await expect(
    page
      .getByRole("button", { name: /Switch to (dark|light) theme/ })
      .filter({ visible: true }),
  ).toHaveCount(1);
});

test("floating chrome never covers the hero's actions", async ({ page }) => {
  const errors = watchPageErrors(page);
  await openHome(page);

  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: heightFor(width) });
    for (const y of [0, 120, 240, 360, 480, 600]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(150);

      const overlaps = await page.evaluate((selectors) => {
        const targets = [
          ...document.querySelectorAll("[data-hero-chrome]"),
        ].map((element) => element.getBoundingClientRect());
        return [...document.querySelectorAll(selectors.join(","))].flatMap(
          (button) => {
            if (getComputedStyle(button).visibility === "hidden") return [];
            const rect = button.getBoundingClientRect();
            const hit =
              rect.width > 0 &&
              targets.some(
                (target) =>
                  rect.left < target.right &&
                  rect.right > target.left &&
                  rect.top < target.bottom &&
                  rect.bottom > target.top,
              );
            return hit ? [button.getAttribute("aria-label") || "theme"] : [];
          },
        );
      }, CHROME);

      expect(
        overlaps,
        `chrome over the actions at ${width}px, scrollY ${y}`,
      ).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the hero is complete", async ({ page }) => {
    await page.goto("/");
    // The route's loading fallback must be gone and the streamed page shown.
    await expect(page.locator(".route-fallback")).toBeHidden();
    await expect(page.locator("h1")).toHaveText(HEADLINE);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("#operating-model")).toContainText("Al Aminn");
    await expect(page.locator("#operating-model ul > li")).toHaveCount(8);
    const hero = page.locator("#home");
    await expect(
      hero.getByRole("link", { name: "Schedule a Meeting" }),
    ).toBeVisible();
    await expect(
      hero.getByRole("link", { name: "Explore Impact & Work" }),
    ).toBeVisible();
    await expect(hero.locator("[data-hero-trust]")).toBeVisible();
    // The floating controls need JavaScript, so they are not shown.
    await expect(
      page.locator("button[aria-label='Open search (Cmd+K)']"),
    ).toBeHidden();
    await expect(page.locator("[role='radiogroup']")).toBeHidden();
    await expect(
      page.locator("button[aria-label='Open live support']"),
    ).toBeHidden();
  });
});
