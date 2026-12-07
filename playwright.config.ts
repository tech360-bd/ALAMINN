import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for the Command Center.
 *
 * The suite runs against an already-running instance, so it never starts a
 * server or touches a database on its own:
 *
 *   PLAYWRIGHT_BASE_URL     instance to test (default http://127.0.0.1:3100)
 *   ADMIN_E2E_EMAIL         an active admin account on that instance
 *   ADMIN_E2E_PASSWORD      its password
 *
 * Optional, for a sandbox without Playwright's downloaded browsers:
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH   path to a Chromium binary
 *   PLAYWRIGHT_CHROMIUM_ARGS              extra launch flags, space separated
 *
 * Without credentials every test is skipped rather than failed: a green run
 * that executed nothing is reported as skipped, not as a pass.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3100";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const extraArgs = (process.env.PLAYWRIGHT_CHROMIUM_ARGS || "").split(" ").filter(Boolean);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  // One worker: sign-in is rate-limited per account.
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    reducedMotion: "reduce",
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: extraArgs,
    },
  },
  projects: [
    {
      name: "desktop-1440",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile-390",
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } },
    },
  ],
});
