import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { verifyDisposableTarget } from './disposable-target.mjs';

/**
 * Disposable Playwright E2E runner (used only by .github/workflows/ci.yml).
 * ---------------------------------------------------------------------------
 * Mirrors tests/fixtures/run-api.mjs: it provisions a fresh SQLite database
 * from the checked-in migrations, generates per-run test-only credentials,
 * starts the local application, and removes the fixture on exit. It then runs
 * the Playwright suite against that instance and REQUIRES that at least one
 * test actually executed: a run where every test is skipped is a failure, not
 * a green pass.
 *
 * The application under test is the standalone production build produced by
 * the `build` CI job (downloaded as an artifact), so E2E exercises the same
 * bundle that ships — not a dev server.
 */

function allocateFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

const appPort = process.env.ALAMINN_DISPOSABLE_PORT
  ? Number(process.env.ALAMINN_DISPOSABLE_PORT)
  : await allocateFreePort();
const baseUrl = `http://127.0.0.1:${appPort}`;

const disk = execFileSync(process.execPath, ['tests/fixtures/init-sqlite.mjs'], { encoding: 'utf8' }).trim();
const secret = () => randomBytes(32).toString('hex');
const adminEmail = 'ci-admin@alaminn.info';
const adminPassword = `${randomBytes(16).toString('base64url')}Aa1!`;

const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: `file:${disk}`,
  JWT_SECRET: secret(),
  AUTH_SECRET: secret(),
  SESSION_SECRET: secret(),
  CRON_SECRET: secret(),
  INTEGRATION_ENCRYPTION_KEY: secret(),
  MFA_ENCRYPTION_KEY: secret(),
  INTERNAL_SERVICE_SECRET: secret(),
  ALAMINN_TEST_INSTANCE: secret(),
  NEXT_TELEMETRY_DISABLED: '1',
  PORT: String(appPort),
  HOSTNAME: '127.0.0.1',
  NEXT_PUBLIC_SITE_URL: 'https://alaminn.info',
  TEST_BASE_URL: baseUrl,
  SECURITY_TEST_BASE: baseUrl,
  STAFF_BOOTSTRAP_EMAIL: 'staff-test@example.invalid',
  STAFF_BOOTSTRAP_PASSWORD: secret(),
  STAFF_BOOTSTRAP_NAME: 'Disposable staff administrator',
  ADMIN_BOOTSTRAP_EMAIL: adminEmail,
  ADMIN_BOOTSTRAP_PASSWORD: adminPassword,
  // The seeded SUPER_ADMIN has no MFA enrollment, and production policy
  // fails closed (403 mfa_enrollment_required) without it — which made
  // every admin spec time out at the login redirect. This disposable
  // harness uses the documented explicit warn override instead; the
  // production deployment does not set it. (run-api.mjs gets the same
  // behaviour implicitly via NODE_ENV=development.)
  SUPER_ADMIN_MFA_ENFORCEMENT: 'warn',
  EMAIL_FROM: 'ci@example.invalid',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '25253',
  TEST_SMTP_PORT: '25253',
  SMTP_USER: 'e2e',
  SMTP_PASS: 'local-fixture-only',
  RESEND_API_KEY: '',
  ALAMINN_ECOSYSTEM_API_KEY: secret(),
};

const run = (args) => spawn('npm', args, { env, stdio: 'inherit' });
async function checked(args) {
  const [status] = await once(run(args), 'exit');
  if (status !== 0) throw new Error(`npm ${args.join(' ')} failed`);
}

let app;
const STOP_TIMEOUT_MS = 20_000;
async function stopApp() {
  if (app && app.exitCode === null && app.pid) {
    const stopped = once(app, 'exit');
    process.kill(-app.pid, 'SIGTERM');
    const outcome = await Promise.race([
      stopped.then(() => 'exited'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), STOP_TIMEOUT_MS)),
    ]);
    if (outcome === 'timeout') {
      console.error('[run-e2e] application did not exit within grace period; sending SIGKILL');
      try { process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
      await stopped;
    }
  }
  app = undefined;
}

async function startApp() {
  // The standalone production build from the CI build job (.next/standalone),
  // started through the production wrapper so the same runtime validation that
  // guards real deployments runs here too.
  if (!existsSync(join(process.cwd(), '.next', 'standalone', 'server.js'))) {
    throw new Error('Missing .next/standalone/server.js; run the CI build artifact extraction step first.');
  }
  app = spawn(process.execPath, ['server.js'], { env, stdio: 'inherit', detached: true });
  const end = Date.now() + 120_000;
  for (;;) {
    if (app.exitCode !== null || Date.now() > end) {
      throw new Error(`Standalone app did not become ready on ${baseUrl}`);
    }
    if (await verifyDisposableTarget(baseUrl, env).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// Overall budget for the suite. The job timeout is 45m; without a watchdog
// a hanging suite is killed externally and leaves no summary or failure
// annotations at all (observed 2026-12-26). The annotation reporter streams
// per-test failures and partial summaries, and annotates the last started
// test when this watchdog terminates Playwright.
const WATCHDOG_MS = Number(process.env.PLAYWRIGHT_WATCHDOG_MS ?? 20 * 60_000);
async function runPlaywright() {
  const child = spawn(
    'npx',
    ['playwright', 'test', '--reporter=./tests/fixtures/playwright-annotation-reporter.mjs'],
    {
      env: {
        ...env,
        NODE_ENV: 'test',
        PLAYWRIGHT_BASE_URL: baseUrl,
        ADMIN_E2E_EMAIL: adminEmail,
        ADMIN_E2E_PASSWORD: adminPassword,
      },
      detached: true,
      stdio: 'inherit',
    },
  );
  const watchdog = setTimeout(() => {
    annotate(`Playwright watchdog: suite exceeded ${WATCHDOG_MS}ms budget; terminating (see reporter annotation for the last started test)`);
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }, 30_000);
  }, WATCHDOG_MS);
  const [status] = await once(child, 'exit');
  clearTimeout(watchdog);
  return { status };
}

// Republish runner/test failures as GitHub check-run annotations so they
// are readable via the API (runner logs may not be). Locations and first
// error lines only -- never credentials or page secrets.
function annotate(errorText) {
  if (!process.env.GITHUB_ACTIONS) return;
  const escMsg = (s) => String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=run-e2e::${escMsg(String(errorText).split('\n')[0].slice(0, 300))}`);
}
// Per-test failure annotations and the summary file are produced by
// tests/fixtures/playwright-annotation-reporter.mjs (streaming), replacing
// the previous end-of-run JSON-stdout parsing, which lost everything when
// the job was killed at its timeout.

let exitCode = 0;
try {
  await checked(['run', 'db:seed']);
  await checked(['run', 'staff:bootstrap']);
  await startApp();

  console.log(`[run-e2e] running Playwright suite against ${baseUrl}`);
  const { status } = await runPlaywright();

  // The annotation reporter owns tests/e2e-report/e2e-summary.json
  // (rewritten after every test). If Playwright never started, synthesize
  // the failure summary so the artifact upload still has a file.
  const reportPath = join(process.cwd(), 'tests', 'e2e-report', 'e2e-summary.json');
  let summary;
  try {
    summary = JSON.parse(readFileSync(reportPath, 'utf8'));
  } catch {
    console.error('[run-e2e] missing Playwright summary file');
    annotate('Playwright produced no summary file (suite did not start or was killed before first test)');
    summary = { baseUrl, executed: 0, expected: 0, unexpected: 0, flaky: 0, skipped: 0, error: 'missing playwright summary' };
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`);
  }
  if (summary.finished === false) {
    annotate(`Playwright run did not finish (killed by watchdog or crash); partial counts executed=${summary.executed} failed=${summary.unexpected}`);
  }

  console.log(
    `[run-e2e] executed=${summary.executed} passed=${summary.expected} failed=${summary.unexpected} flaky=${summary.flaky} skipped=${summary.skipped}`,
  );
  if (summary.executed === 0) {
    console.error(
      '[run-e2e] ZERO tests executed. A skipped-only run is NOT successful coverage — failing the job.',
    );
    exitCode = 1;
  } else if (status !== 0 || summary.unexpected > 0) {
    console.error('[run-e2e] Playwright reported failures.');
    exitCode = 1;
  }
} catch (error) {
  console.error('[run-e2e]', error);
  annotate(error instanceof Error ? error.message : error);
  exitCode = 1;
} finally {
  await stopApp();
  rmSync(dirname(disk), { recursive: true, force: true });
}

process.exit(exitCode);
