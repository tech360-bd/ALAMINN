import { expect, test } from "@playwright/test";

/**
 * The case-study detail page. Its two "case studies" links used to send the
 * reader to /projects, which lists projects, not case studies.
 */
test("a case study links back to the case-study list", async ({ page }) => {
  await page.goto("/case-studies");
  const href = await page
    .locator('a[href^="/case-studies/"]')
    .first()
    .getAttribute("href");
  test.skip(!href, "the instance has no case study");

  await page.goto(href!);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByRole("link", { name: "All case studies" })).toHaveAttribute(
    "href",
    "/case-studies",
  );
  await expect(page.getByRole("link", { name: "More case studies" })).toHaveAttribute(
    "href",
    "/case-studies",
  );
});
