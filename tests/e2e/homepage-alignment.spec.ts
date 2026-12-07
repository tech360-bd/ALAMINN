import { expect, test } from "@playwright/test";
import { escapeRegExp } from "../support/regex";

/**
 * Homepage layout regressions that the section-image checks do not cover:
 * the contact stepper labels, the ALO Labs pipeline titles and the field
 * rows of the case-study cards.
 */

const CASE_STUDY_FIELDS = ["Context", "Challenge", "Role", "Intervention", "System built"];

test("the contact stepper keeps every step label on one line", async ({ page }) => {
  await page.goto("/");
  const contact = page.locator("#contact");
  await contact.scrollIntoViewIfNeeded();

  for (const label of ["Inquiry Type", "Contact", "Details", "Consent"]) {
    const step = contact.locator("span", { hasText: new RegExp(`^${escapeRegExp(label)}$`) });
    await expect(step, label).toHaveCount(1);
    const box = await step.boundingBox();
    // One line of 10 px text is 15 px high; two lines are 30 px.
    expect(box?.height, `${label} is one line`).toBeLessThanOrEqual(20);
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
});

test("the ALO Labs pipeline connectors are icons, not a text arrow", async ({ page }) => {
  await page.goto("/");
  const labs = page.locator("#alo-labs");
  await labs.scrollIntoViewIfNeeded();

  // The font on the page has no glyph for "→": as text it draws an empty box
  // between the step cards. The connectors are SVG icons now.
  const textArrows = await labs.evaluate(
    (root) =>
      [...root.querySelectorAll("*")].filter(
        (element) => element.children.length === 0 && element.textContent?.trim() === "→",
      ).length,
  );
  expect(textArrows, "no text arrow in the section").toBe(0);
  expect(await labs.locator("svg").count(), "icons are present").toBeGreaterThan(0);
});

test("the case-study cards line their field labels up", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "three columns from 1024 px");
  await page.goto("/");
  const section = page.locator("#case-studies");
  await section.scrollIntoViewIfNeeded();
  const cards = section.locator(".gb-card");
  const count = await cards.count();
  test.skip(count < 2, "needs at least two case-study cards");

  for (const label of CASE_STUDY_FIELDS) {
    await expect
      .poll(
        async () => {
          const tops: number[] = [];
          for (let i = 0; i < count; i++) {
            const box = await cards
              .nth(i)
              .getByText(label, { exact: true })
              .boundingBox();
            if (!box) return Number.POSITIVE_INFINITY;
            tops.push(box.y);
          }
          return Math.round(Math.max(...tops) - Math.min(...tops));
        },
        { message: `${label} starts at the same height in every card`, timeout: 5000 },
      )
      .toBeLessThanOrEqual(1);
  }
});
