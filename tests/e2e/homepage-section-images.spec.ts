import { expect, test } from "@playwright/test";

/**
 * One image per homepage section. The public homepage needs no credentials,
 * so this runs against any instance, in each project's own viewport.
 *
 * `recommendations` is left out: it only renders when the instance has
 * endorsements or a profile URL. `home` (the hero) is left out: the hero is
 * intentionally typographic — no portrait/avatar by design (see
 * hero.tsx). Its existence/visibility is still asserted below.
 */
const SECTIONS = [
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

  for (const id of SECTIONS) {
    const section = page.locator(`#${id}`);
    await expect(section, `${id} exists`).toHaveCount(1);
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
