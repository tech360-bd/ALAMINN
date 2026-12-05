import { expect, test, type Page } from "@playwright/test";

/**
 * The key-free growth tools added in Phase 4, driven through the real
 * admin UI against a running instance: the UTM builder and keyword check
 * in the SEO workspace, the hashtag generator in the Social workspace.
 * Skipped without admin credentials.
 */

const EMAIL = process.env.ADMIN_E2E_EMAIL;
const PASSWORD = process.env.ADMIN_E2E_PASSWORD;

test.skip(
  !EMAIL || !PASSWORD,
  "Set ADMIN_E2E_EMAIL and ADMIN_E2E_PASSWORD to run admin tests.",
);

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.fill("#email", EMAIL!);
  await page.fill("#password", PASSWORD!);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => url.pathname === "/admin");
}

test("UTM builder, keyword check and hashtag generator work in the admin UI", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await login(page);

  // ── SEO workspace ────────────────────────────────────────────────────────
  await page.goto("/admin/seo-dashboard");
  const utm = page.locator("section", {
    has: page.getByRole("heading", { name: "Campaign link builder (UTM)" }),
  });
  await utm.getByLabel("Page", { exact: true }).fill("/higher-study");
  await utm.getByLabel("Source", { exact: true }).fill("LinkedIn");
  await utm.getByLabel("Medium", { exact: true }).fill("social");
  await utm.getByLabel("Campaign", { exact: true }).fill("Spring 2026");
  await utm.getByRole("button", { name: "Build link" }).click();

  const link = utm.getByLabel("Campaign link");
  await expect(link).toBeVisible();
  await expect(link).toHaveValue(
    "https://alaminn.info/higher-study?utm_source=linkedin&utm_medium=social&utm_campaign=spring-2026",
  );

  const keyword = page.locator("section", {
    has: page.getByRole("heading", { name: "Keyword check" }),
  });
  await keyword.getByLabel("Page", { exact: true }).fill("/higher-study");
  await keyword
    .getByLabel("Keyword or phrase", { exact: true })
    .fill("higher study");
  await keyword.getByRole("button", { name: "Check page" }).click();

  await expect(keyword.getByText("Keyword score:")).toBeVisible();
  await expect(keyword.getByText("Phrase in the page title")).toBeVisible();
  await expect(keyword.getByText("Occurrences:")).toBeVisible();

  // ── Social workspace ─────────────────────────────────────────────────────
  await page.goto("/admin/social-scheduler");
  const hashtags = page.locator("section", {
    has: page.getByRole("heading", { name: "Hashtag generator" }),
  });
  await hashtags
    .getByLabel("Post title", { exact: true })
    .fill("Higher Study in the UK");
  await hashtags
    .getByLabel("Post body", { exact: true })
    .fill(
      "Higher study planning for UK universities. Higher study needs early planning.",
    );
  await hashtags.getByRole("button", { name: "Generate tags" }).click();

  await expect(
    hashtags.getByText("#HigherStudy", { exact: true }),
  ).toBeVisible();
  await expect(hashtags.getByText("#uk", { exact: true })).toBeVisible();
  await expect(
    hashtags.getByRole("button", { name: "Copy all" }),
  ).toBeVisible();

  expect(errors).toEqual([]);
});
