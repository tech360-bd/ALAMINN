import { expect, test } from "@playwright/test";

/**
 * Homepage sections and their imagery. The public homepage needs no
 * credentials, so this runs against any instance, in each project's own
 * viewport.
 *
 * Not every section carries a photo by design: the hero is typographic,
 * `expertise` shows an SVG architecture diagram (`role="img"` with an
 * aria-label, no <img>), and sections like `my-work`, `faq` or `contact`
 * are text/card based. So existence is asserted for every section, image
 * loading only where the design actually has images.
 *
 * `recommendations` is left out entirely: it only renders when the
 * instance has endorsements or a profile URL.
 */
const ALL_SECTIONS = [
  "connect-profile",
  "expertise",
  "my-work",
  "work-system",
  "impact",
  "projects",
  "case-studies",
  "gallery",
  "alo-labs",
  "audiences",
  "insights",
  "resources",
  "faq",
  "verification",
  "profile",
  "work-with-me",
  "social",
  "newsletter",
  "contact",
];

/** Sections whose design includes at least one <img>. */
const IMAGE_SECTIONS = [
  "connect-profile",
  "work-system",
  "impact",
  "projects",
  "gallery",
  "alo-labs",
  "audiences",
  "verification",
  "profile",
];

test("every section shows a loaded image with alt text", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#home")).toBeVisible();

  // Scroll the whole page once so every lazy image starts loading.
  await page.evaluate(async () => {
    const end = document.body.scrollHeight;
    for (let y = 0; y <= end; y += 500) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  for (const id of ALL_SECTIONS) {
    await expect(page.locator(`#${id}`), `${id} exists`).toHaveCount(1);
  }

  // The expertise architecture is an SVG diagram exposed as a single
  // labelled image rather than an <img> photograph.
  const diagram = page.locator('#expertise [role="img"]');
  await expect(diagram, "expertise diagram exists").toHaveCount(1);
  expect(
    (await diagram.getAttribute("aria-label"))?.trim().length,
    "expertise diagram is labelled",
  ).toBeGreaterThan(0);

  for (const id of IMAGE_SECTIONS) {
    const section = page.locator(`#${id}`);
    const images = section.locator("img");
    const count = await images.count();
    expect(count, `${id} has an image`).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const image = images.nth(i);
      const alt = await image.getAttribute("alt");
      expect(alt?.trim().length, `${id} image ${i} alt`).toBeGreaterThan(0);
      await expect
        .poll(
          () =>
            image.evaluate(
              (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
            ),
          { message: `${id} image ${i} loaded`, timeout: 15000 },
        )
        .toBe(true);
    }
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
});
