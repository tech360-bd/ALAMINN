import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Streaming Playwright reporter for tests/fixtures/run-e2e.mjs.
 * ---------------------------------------------------------------------------
 * Why not the built-in JSON reporter? Its output only flushes when the run
 * finishes, so a suite that hangs or is killed by the job timeout leaves CI
 * with no evidence at all (this happened: 45m timeout, zero diagnostics).
 * This reporter instead:
 *   - emits a ::error annotation per failed test as it finishes
 *     (file/line/title + first error line only — never page secrets),
 *   - rewrites tests/e2e-report/e2e-summary.json after every test, so a
 *     killed run still leaves an accurate partial summary for the
 *     `Upload E2E execution summary` step,
 *   - on SIGTERM (the runner watchdog) annotates the last started test —
 *     the prime hang suspect — before exiting.
 * Local `npx playwright test` runs keep the config's list reporter; this
 * reporter is selected only by run-e2e.mjs via --reporter.
 */
export default class AnnotationReporter {
  constructor(options = {}) {
    this.summaryPath = options.summaryPath ?? join(process.cwd(), 'tests', 'e2e-report', 'e2e-summary.json');
    this.counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
    this.failures = [];
    this.lastStarted = null;
    this.startedAt = new Date().toISOString();
    this._signalHandler = () => {
      const last = this.lastStarted;
      this._annotate(
        `playwright terminated by watchdog; last test started: ${last ? `${last.file}:${last.line} ${last.title}` : '(none recorded)'}; counts=${JSON.stringify(this.counts)}`,
      );
      this._writeSummary(true);
      process.exit(130);
    };
  }

  onBegin() {
    process.on('SIGTERM', this._signalHandler);
    process.on('SIGINT', this._signalHandler);
    this._writeSummary(false);
  }

  onTestBegin(test) {
    const loc = test.location ?? {};
    this.lastStarted = {
      file: this._rel(loc.file),
      line: loc.line ?? '',
      title: test.titlePath?.().join(' › ') ?? test.title ?? '(unknown)',
      at: new Date().toISOString(),
    };
  }

  onTestEnd(test, result) {
    const status = result.status;
    if (status === 'passed') {
      this.counts.expected += 1;
    } else if (status === 'skipped') {
      this.counts.skipped += 1;
    } else {
      this.counts.unexpected += 1;
      const loc = test.location ?? {};
      const file = this._rel(loc.file);
      const title = test.titlePath?.().join(' › ') ?? test.title ?? '(unknown)';
      const message = String(result.errors?.[0]?.message ?? result.error?.message ?? '').split('\n')[0].slice(0, 300);
      this.failures.push({ file, line: loc.line ?? '', title, status, message });
      this._annotate(`${title} -- ${message}`, file, loc.line ?? '');
    }
    this._writeSummary(false);
  }

  onEnd() {
    process.off('SIGTERM', this._signalHandler);
    process.off('SIGINT', this._signalHandler);
    this._writeSummary(true);
  }

  _rel(file) {
    const f = String(file ?? '');
    return f.startsWith(process.cwd()) ? f.slice(process.cwd().length + 1) : f;
  }

  _escMsg(s) {
    return String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  }

  _escProp(s) {
    return this._escMsg(s).replaceAll(':', '%3A').replaceAll(',', '%2C');
  }

  _annotate(message, file = '', line = '') {
    const where = file ? ` file=${this._escProp(file)},line=${line},` : ' ';
    process.stderr.write(`::error${where}title=Playwright failure::${this._escMsg(message)}\n`);
  }

  _writeSummary(finished) {
    try {
      mkdirSync(dirname(this.summaryPath), { recursive: true });
      const summary = {
        baseUrl: process.env.PLAYWRIGHT_BASE_URL ?? '',
        executed: this.counts.expected + this.counts.unexpected + this.counts.flaky,
        expected: this.counts.expected,
        unexpected: this.counts.unexpected,
        flaky: this.counts.flaky,
        skipped: this.counts.skipped,
        finished,
        startedAt: this.startedAt,
        finishedAt: new Date().toISOString(),
        lastStarted: this.lastStarted,
        failures: this.failures.slice(0, 100),
      };
      writeFileSync(this.summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
    } catch {
      // Summary persistence must never crash the test run.
    }
  }
}
