import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Plain .mjs reporter (no @playwright/test runtime imports), duck-typed hooks.
import AnnotationReporter from "../../tests/fixtures/playwright-annotation-reporter.mjs";

const fakeTest = (title: string, line = 12) => ({
  title,
  titlePath: () => ["tests/e2e/example.spec.ts", title],
  location: { file: join(process.cwd(), "tests/e2e/example.spec.ts"), line },
});

describe("playwright-annotation-reporter", () => {
  let dir: string;
  let summaryPath: string;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pw-reporter-"));
    summaryPath = join(dir, "e2e-summary.json");
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });

  it("counts results, annotates failures, and maintains the summary file", () => {
    const reporter = new AnnotationReporter({ summaryPath });
    reporter.onBegin();

    const passing = fakeTest("passes");
    reporter.onTestBegin(passing);
    reporter.onTestEnd(passing, { status: "passed" });

    const failing = fakeTest("fails", 42);
    reporter.onTestBegin(failing);
    reporter.onTestEnd(failing, {
      status: "failed",
      errors: [{ message: "expect(locator).toBeVisible() failed\n    at spec.ts:42" }],
    });

    const skipped = fakeTest("skips");
    reporter.onTestBegin(skipped);
    reporter.onTestEnd(skipped, { status: "skipped" });

    reporter.onEnd();

    const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
    expect(summary).toMatchObject({ executed: 2, expected: 1, unexpected: 1, flaky: 0, skipped: 1, finished: true });
    expect(summary.failures).toEqual([
      expect.objectContaining({
        file: "tests/e2e/example.spec.ts",
        line: 42,
        title: "tests/e2e/example.spec.ts › fails",
        status: "failed",
      }),
    ]);
    expect(summary.lastStarted.title).toContain("skips");

    const written = stderrSpy.mock.calls.map((call: Array<unknown>) => String(call[0])).join("");
    expect(written).toContain("::error file=tests/e2e/example.spec.ts,line=42,title=Playwright failure::");
    expect(written).toContain("expect(locator).toBeVisible() failed");
    // The second error line (stack) must not leak into the annotation.
    expect(written).not.toContain("at spec.ts:42");
  });

  it("writes a partial (unfinished) summary before any test ends", () => {
    const reporter = new AnnotationReporter({ summaryPath });
    reporter.onBegin();
    const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
    expect(summary).toMatchObject({ executed: 0, finished: false });
    reporter.onEnd();
  });
});
