import { expect, test, type Page } from "@playwright/test";

/**
 * Block 1 — Hero. The public homepage needs no credentials, so these tests
 * run against any instance. Layout is checked at five widths inside each
 * project, which covers desktop, tablet and mobile in one suite.
 */

const WIDTHS = [360, 390, 768, 1024, 1440];
const HEADLINE =
  "Transforming Strategy Into Scalable Operations, Growth and Intelligent Systems";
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
  // The diagram sets this on mount, which means the page's client code is live
  // and the floating controls have had their first chance to step aside.
  await expect(page.locator("#home")).toHaveAttribute("data-motion", "running");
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
    hero.getByRole("link", { name: "Schedule a Strategic Conversation" }),
  ).toHaveAttribute("href", "#contact");
  await expect(
    hero.getByRole("link", { name: "Explore the Ecosystem" }),
  ).toHaveAttribute("href", "#projects");
  await expect(hero).toContainText("Executive Operations");
  await expect(hero).toContainText("Based in Bangladesh.");
  await expect(hero).toContainText("Evidence-controlled publishing");
  await expect(hero).toContainText("Bangladesh-based");
  await expect(hero).toContainText("8 expertise modules");

  const figure = hero.locator("figure");
  await expect(figure).toContainText("Operating model");
  await expect(figure).toContainText("Complexity");
  await expect(figure).toContainText("Clarity");
  await expect(figure.locator(".om-node__text")).toHaveCount(8);
  for (const domain of DOMAINS) {
    await expect(
      figure.locator(".om-node__text", { hasText: domain }),
    ).toHaveCount(1);
  }
  await expect(figure.locator(".om-core__name")).toHaveText("Al Aminn");
  await expect(figure.getByRole("img")).toHaveAttribute(
    "aria-label",
    /Al Aminn at the centre of eight connected domains/,
  );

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
      const selectors = [
        "h1",
        "[data-hero-chrome] a",
        "figcaption",
        ".om-node__text",
        ".om-core__orb",
      ];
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
  // match the rendered one rather than the first in document order.
  const theme = page
    .locator("[role='radiogroup'][aria-label='Color theme']")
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
      .locator("[role='radiogroup'][aria-label='Color theme']")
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

test.describe("motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("can be paused and resumed", async ({ page }) => {
    const errors = watchPageErrors(page);
    await openHome(page);
    const hero = page.locator("#home");
    await expect(hero).toHaveAttribute("data-motion", "running");

    await page.getByRole("button", { name: "Pause motion" }).click();
    await expect(hero).toHaveAttribute("data-motion", "paused");
    await expect(
      page.getByRole("button", { name: "Play motion" }),
    ).toBeVisible();
    const states = await page.evaluate(() =>
      [".om-core__lift", ".om-link__pulse", ".animate-cta-glow-pulse"].map(
        (selector) =>
          getComputedStyle(document.querySelector(selector)!)
            .animationPlayState,
      ),
    );
    expect(states).toEqual(["paused", "paused", "paused"]);

    await page.getByRole("button", { name: "Play motion" }).click();
    await expect(hero).toHaveAttribute("data-motion", "running");
    expect(errors).toEqual([]);
  });

  test("tilts with the pointer and stops while the hero is off screen", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await openHome(page);
    const hero = page.locator("#home");
    await expect(hero).toHaveAttribute("data-motion", "running");

    const box = (await page
      .locator(".om-scene")
      .scrollIntoViewIfNeeded()
      .then(() => page.locator(".om-scene").boundingBox()))!;
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2);
    await expect
      .poll(() =>
        page.evaluate(() =>
          Number.parseFloat(
            getComputedStyle(
              document.querySelector(".om-stage")!,
            ).getPropertyValue("--om-tilt-y"),
          ),
        ),
      )
      .toBeGreaterThan(1);

    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect(hero).toHaveAttribute("data-motion", "paused");
    expect(errors).toEqual([]);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the hero is complete", async ({ page }) => {
    await page.goto("/");
    // The route's loading fallback must be gone and the streamed page shown.
    await expect(page.locator(".route-fallback")).toBeHidden();
    await expect(page.locator("h1")).toHaveText(HEADLINE);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".om-node__text")).toHaveCount(8);
    await expect(page.locator(".om-core__name")).toHaveText("Al Aminn");
    const hero = page.locator("#home");
    await expect(
      hero.getByRole("link", { name: "Schedule a Strategic Conversation" }),
    ).toBeVisible();
    await expect(
      hero.getByRole("link", { name: "Explore the Ecosystem" }),
    ).toBeVisible();
    const box = (await page.locator(".om-plate--top").boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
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
