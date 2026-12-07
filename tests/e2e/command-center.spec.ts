import { expect, test, type Page } from "@playwright/test";

/**
 * Command Center shell and Executive Overview, exercised against a running
 * instance with a real admin session. Counters are read from the API response
 * so the assertions compare the UI with the backend, not with a fixed number.
 */

const EMAIL = process.env.ADMIN_E2E_EMAIL;
const PASSWORD = process.env.ADMIN_E2E_PASSWORD;

const STATUS_LABELS = [
  "Clear",
  "Needs attention",
  "No records",
  "Not configured",
  "Not verified",
  "Restricted",
  "Unavailable",
];

const isMobileProject = () => test.info().project.name.startsWith("mobile");

test.beforeEach(() => {
  test.skip(
    !EMAIL || !PASSWORD,
    "Set ADMIN_E2E_EMAIL and ADMIN_E2E_PASSWORD for an admin account on PLAYWRIGHT_BASE_URL."
  );
});

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.fill("#email", EMAIL!);
  await page.fill("#password", PASSWORD!);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => url.pathname === "/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Executive Overview" })).toBeVisible();
}

/** Fail the test if the page threw an uncaught error. */
function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("overview renders one card per workspace reported by the API", async ({ page }) => {
  const errors = watchPageErrors(page);
  // The request is made while the page loads after sign-in, so listen first.
  const responsePromise = page.waitForResponse(
    (r) => r.url().includes("/api/v1/admin/executive-overview") && r.request().method() === "GET"
  );
  await login(page);

  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const body = await response.json();
  const workspaces = body.data.workspaces as { id: string; status: string; metrics: unknown[] }[];
  expect(workspaces).toHaveLength(14);

  const cards = page.locator("section[aria-labelledby='workspaces-title'] [data-slot='card']");
  await expect(cards).toHaveCount(14);
  for (const workspace of workspaces) {
    const card = page
      .locator(`#workspace-${workspace.id}`)
      .locator("xpath=ancestor::*[@data-slot='card'][1]");
    await expect(card).toBeVisible();
    const badgeText = (await card.locator("[data-slot='badge']").first().textContent())?.trim();
    expect(STATUS_LABELS).toContain(badgeText);
    // Every counter the API returned for this workspace is shown.
    await expect(card.locator("dl > div")).toHaveCount(workspace.metrics.length);
  }
  await expect(page.getByText(/Updated /)).toBeVisible();
  expect(errors).toEqual([]);
});

test("overview shows an error with a working retry when the API fails", async ({ page }) => {
  await login(page);
  await expect(page.locator("#workspace-social")).toBeVisible();

  let blocked = true;
  await page.route("**/api/v1/admin/executive-overview", async (route) => {
    if (blocked) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ success: false, message: "Unavailable for test", data: null, meta: {}, errors: ["test"] }) });
    else await route.continue();
  });

  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("Unavailable for test").first()).toBeVisible();
  await expect(page.locator("#workspace-social")).toHaveCount(0);

  blocked = false;
  await page.getByRole("button", { name: "Retry" }).first().click();
  await expect(page.locator("#workspace-social")).toBeVisible();
});

test("skip link is the first tab stop and moves focus to the content", async ({ page }) => {
  await login(page);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("command palette searches and navigates", async ({ page }) => {
  test.skip(isMobileProject(), "Keyboard shortcut is covered on desktop.");
  const errors = watchPageErrors(page);
  await login(page);

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command Center navigation" });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder(/Search workspaces/).fill("unified inbox");
  await palette.getByRole("option", { name: /Unified Inbox/ }).first().click();

  await page.waitForURL((url) => url.pathname === "/admin/inbox");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Unified Inbox");
  await expect(palette).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("sidebar collapse persists across reloads", async ({ page }) => {
  test.skip(isMobileProject(), "The desktop sidebar is hidden on mobile.");
  await login(page);

  const sidebar = page.locator("aside").first();
  const expanded = await sidebar.boundingBox();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  const collapsed = await sidebar.boundingBox();
  expect(collapsed!.width).toBeLessThan(expanded!.width);

  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
});

test("the active workspace expands and marks the current page", async ({ page }) => {
  test.skip(isMobileProject(), "The desktop sidebar is hidden on mobile.");
  await login(page);
  await page.goto("/admin/social/accounts");

  const nav = page.getByRole("navigation", { name: "Workspaces" });
  await expect(nav.getByRole("link", { name: "Connected Accounts" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("button", { name: "Collapse Social Command Center" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Social Command Center");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Connected Accounts");
});

test("notifications menu lists unread items and marks them read", async ({ page }) => {
  await login(page);
  const title = `E2E notification ${Date.now()}`;
  const created = await page.evaluate(async (notificationTitle) => {
    const res = await fetch("/api/v1/admin/notifications", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "system", title: notificationTitle, message: "Created by the end-to-end test." }),
    });
    return res.ok;
  }, title);
  expect(created).toBe(true);

  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText(title)).toBeVisible();
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByText("No unread notifications.")).toBeVisible();
  // Dropdown entries expose the menuitem role, not the link role.
  await page.getByRole("menuitem", { name: "View all notifications" }).click();
  await page.waitForURL((url) => url.pathname === "/admin/notifications");
});

test("theme choice applies and persists", async ({ page }) => {
  await login(page);
  const html = page.locator("html");
  const before = await html.getAttribute("class");

  await page.getByRole("button", { name: "Theme" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(html).toHaveClass(/dark/);
  await page.reload();
  await expect(html).toHaveClass(/dark/);

  await page.getByRole("button", { name: "Theme" }).click();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await expect(html).toHaveClass(/light/);
  expect(before ?? "").toMatch(/light|dark/);
});

test("mobile drawer opens, navigates and closes", async ({ page }) => {
  test.skip(!isMobileProject(), "Mobile navigation is covered by the mobile project.");
  await login(page);

  const menu = page.getByRole("button", { name: "Open menu" });
  await expect(menu).toBeVisible();
  await menu.click();
  const drawer = page.locator("#cc-mobile-drawer");
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "CRM & Contacts" }).click();
  await page.waitForURL((url) => url.pathname === "/admin/crm");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("no horizontal overflow at this viewport", async ({ page }) => {
  await login(page);
  await page.waitForLoadState("networkidle");
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);
});

/** The fourteen workspace hubs (B–O) and the label the frame must show. */
const HUBS = [
  { id: "twin", href: "/admin/ai-agents", label: "AI Digital Twin" },
  { id: "inbox", href: "/admin/inbox", label: "Unified Inbox" },
  { id: "social", href: "/admin/social", label: "Social Command Center" },
  { id: "email", href: "/admin/email", label: "Email Center" },
  { id: "messaging", href: "/admin/whatsapp-ai", label: "WhatsApp & SMS" },
  { id: "crm", href: "/admin/crm", label: "CRM & Contacts" },
  { id: "content", href: "/admin/cms", label: "Content Studio" },
  { id: "campaigns", href: "/admin/marketing", label: "Campaigns & Marketing" },
  { id: "automation", href: "/admin/automation", label: "Automation Studio" },
  { id: "projects", href: "/admin/projects", label: "Projects & Tasks" },
  { id: "analytics", href: "/admin/analytics", label: "Analytics & Reports" },
  { id: "integrations", href: "/admin/integrations", label: "Integrations Hub" },
  { id: "governance", href: "/admin/approvals", label: "Approvals & Governance" },
  { id: "system", href: "/admin/audit-logs", label: "System Health & Audit" },
];

test.describe("workspace hubs", () => {
  for (const hub of HUBS) {
    test(`${hub.href} shows the workspace heading, its status and its live counters`, async ({ page }) => {
      const errors = watchPageErrors(page);
      await login(page);

      // The frame requests its own counters when the page mounts.
      const responsePromise = page.waitForResponse(
        (r) => r.url().includes(`/api/v1/admin/executive-overview?workspace=${hub.id}`) && r.request().method() === "GET"
      );
      await page.goto(hub.href);
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      const workspace = (await response.json()).data.workspace as {
        status: string;
        note: string;
        metrics: unknown[];
      };

      // One h1 on the page, and it is the workspace label from the registry.
      const h1 = page.getByRole("heading", { level: 1 });
      await expect(h1).toHaveCount(1);
      await expect(h1).toHaveText(hub.label);

      const header = page.locator("main > div > header");
      const badgeText = (await header.locator("[data-slot='badge']").first().textContent())?.trim();
      expect(STATUS_LABELS).toContain(badgeText);
      await expect(header).toContainText(workspace.note);

      // The frame shows exactly the counters the API returned for this workspace.
      const counters = page.locator(`section[aria-labelledby='${hub.id}-counters']`);
      await expect(counters.getByRole("heading", { name: "Live counters" })).toBeVisible();
      if (workspace.status === "restricted") {
        await expect(counters).toContainText("does not grant access");
      } else {
        await expect(counters.locator("dl")).toHaveCount(workspace.metrics.length);
      }

      const size = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);
      expect(errors).toEqual([]);
    });
  }
});
