import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The projects console, driven through the real admin UI against a running
 * instance: create a project with a cover, a gallery picture and tagged
 * case-study lines, see it on its public page, change it, and delete it.
 *
 * Nothing is uploaded — the pictures are existing public files — so the
 * test leaves no file behind. Skipped without admin credentials.
 */

const EMAIL = process.env.ADMIN_E2E_EMAIL;
const PASSWORD = process.env.ADMIN_E2E_PASSWORD;

test.skip(
  !EMAIL || !PASSWORD,
  "Set ADMIN_E2E_EMAIL and ADMIN_E2E_PASSWORD to run admin tests.",
);

const STAMP = Date.now();
const NAME = `E2E Case Study Project ${STAMP}`;
const SLUG = `e2e-case-study-${STAMP}`;

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.fill("#email", EMAIL!);
  await page.fill("#password", PASSWORD!);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => url.pathname === "/admin");
}

/** The bordered block of one picture field (cover, hero, phone hero). */
function pictureField(page: Page, dialog: Locator, label: string): Locator {
  return dialog.locator("div.grid.gap-3.rounded-lg.border", {
    has: page.getByLabel(label, { exact: true }),
  });
}

test("an editor can create, publish, change and delete a project case study", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());

  await login(page);
  const origin = new URL(page.url()).origin;
  try {
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "Add Project" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Add Project" })).toBeVisible();
  for (const group of ["Basics", "Pictures", "Case study"]) {
    await expect(dialog.getByRole("heading", { name: group, exact: true })).toBeVisible();
  }

  // ── Basics ────────────────────────────────────────────────────────────
  await dialog.getByLabel("Project Name").fill(NAME);
  await dialog.getByLabel("Slug").fill(SLUG);
  await dialog.locator("#category").click();
  await page.getByRole("option", { name: "Software" }).click();
  await dialog.getByLabel("Short Description").fill("A project created by the browser test.");
  await dialog.locator("#status").click();
  await page.getByRole("option", { name: "Active" }).click();
  await dialog.locator("#visibility").click();
  await page.getByRole("option", { name: "Public" }).click();

  // ── Pictures ──────────────────────────────────────────────────────────
  const cover = pictureField(page, dialog, "Cover picture (cards and lists)");
  await cover.getByLabel("Cover picture (cards and lists)").fill("/projects/tech360-cover.jpg");
  await cover.getByLabel("Alt text").fill("Layered translucent software panels (AI-generated image)");
  await cover.getByLabel("Focal point").fill("50% 40%");
  await cover.locator("#coverMedia-ratio").click();
  await page.getByRole("option", { name: "4:3" }).click();

  await dialog.locator("#galleryItems").fill("/projects/english-ai-cover.jpg");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.locator("#galleryItems-alt-0").fill("An open book of light (AI-generated image)");

  // ── Case study ────────────────────────────────────────────────────────
  await dialog.getByLabel("Modules and features").fill(
    "[implemented] Core — the first module\n[planned] Extras — a later module",
  );
  await dialog.getByLabel("Roadmap").fill("[planned] Next — the next step");

  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toHaveCount(0);

  // ── The public page ───────────────────────────────────────────────────
  await page.goto(`/projects/${SLUG}`);
  await expect(page.getByRole("heading", { name: NAME, level: 1 })).toBeVisible();
  await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();
  const coverImage = page.locator("article img").first();
  await expect(coverImage).toHaveAttribute("alt", /AI-generated image/);
  await expect
    .poll(() => coverImage.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(page.getByRole("heading", { name: "Core" })).toBeVisible();
  await expect(page.getByText("Implemented", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Extras" })).toBeVisible();
  await expect(page.getByText("Planned", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Roadmap" })).toBeVisible();
  await expect(page.getByAltText("An open book of light (AI-generated image)")).toBeVisible();
  // A part that was left empty is named, not invented.
  await expect(page.getByRole("heading", { name: "Not published yet" })).toBeVisible();

  // ── Change it ─────────────────────────────────────────────────────────
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: `Edit ${NAME}` }).click();
  const editDialog = page.getByRole("dialog");
  await expect(editDialog.getByLabel("Cover picture (cards and lists)")).toHaveValue(
    "/projects/tech360-cover.jpg",
  );
  await editDialog.getByLabel("Subtitle").fill("Changed by the browser test");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(editDialog).toHaveCount(0);

  await page.goto(`/projects/${SLUG}`);
  await expect(page.getByText("Changed by the browser test")).toBeVisible();

  // ── The console links to the page an editor sees ──────────────────────
  await page.goto("/admin/projects");
  const previewHref = await page.getByRole("link", { name: `Preview ${NAME}` }).getAttribute("href");
  expect(previewHref).toBe(`/projects/${SLUG}?preview=1`);
  const preview = await page.request.get(previewHref!);
  expect(preview.status()).toBe(200);
  expect(await preview.text()).toContain(NAME);

  // ── Delete it ─────────────────────────────────────────────────────────
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: `Delete ${NAME}` }).click();
  await expect(page.getByRole("button", { name: `Edit ${NAME}` })).toHaveCount(0);

  await page.goto(`/projects/${SLUG}`);
  await expect(page.getByRole("heading", { name: NAME, level: 1 })).toHaveCount(0);
  } finally {
    // Leave nothing behind, even when an expectation fails half-way.
    const list = await page.request.get(`/api/v1/admin/projects?q=${SLUG}`);
    const items = (await list.json()).data as Array<{ id: string; slug: string }>;
    for (const item of items.filter((project) => project.slug === SLUG)) {
      await page.request.delete(`/api/v1/admin/projects/${item.id}`, { headers: { Origin: origin } });
    }
  }

  expect(errors, "no page errors").toEqual([]);
});
