import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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

async function runPlaywright() {
  const child = spawn(
    'npx',
    ['playwright', 'test', '--reporter=json'],
    {
      env: {
        ...env,
        NODE_ENV: 'test',
        PLAYWRIGHT_BASE_URL: baseUrl,
        ADMIN_E2E_EMAIL: adminEmail,
        ADMIN_E2E_PASSWORD: adminPassword,
      },
      detached: true,
    },
  );
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));
  const [status] = await once(child, 'exit');
  return { status, stdout };
}

// Republish runner/test failures as GitHub check-run annotations so they
// are readable via the API (runner logs may not be). Locations and first
// error lines only -- never credentials or page secrets.
function annotate(errorText) {
  if (!process.env.GITHUB_ACTIONS) return;
  const escMsg = (s) => String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=run-e2e::${escMsg(String(errorText).split('\n')[0].slice(0, 300))}`);
}
function annotateSpecFailures(jsonText) {
  if (!process.env.GITHUB_ACTIONS) return;
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch { return; }
  const escMsg = (s) => String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const escProp = (s) => escMsg(s).replaceAll(':', '%3A').replaceAll(',', '%2C');
  const failures = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        for (const r of t.results ?? []) {
          if (r.status === 'passed' || r.status === 'skipped') continue;
          const loc = spec.location ?? {};
          const file = String(loc.file ?? '').startsWith(process.cwd())
            ? String(loc.file).slice(process.cwd().length + 1) : String(loc.file ?? '');
          const msg = (r.errors?.[0]?.message ?? r.error?.message ?? '').split('\n')[0].slice(0, 300);
          failures.push({ file, line: loc.line ?? '', title: spec.title ?? '', msg });
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of parsed.suites ?? []) walk(suite);
  for (const f of failures.slice(0, 50)) {
    console.log(`::error file=${escProp(f.file)},line=${f.line},title=Playwright failure::${escMsg(`${f.title} -- ${f.msg}`)}`);
  }
}

function summarize(jsonText) {
  const parsed = JSON.parse(jsonText);
  const stats = parsed.stats ?? {};
  const expected = Number(stats.expected ?? 0);
  const unexpected = Number(stats.unexpected ?? 0);
  const flaky = Number(stats.flaky ?? 0);
  const skipped = Number(stats.skipped ?? 0);
  return {
    baseUrl,
    executed: expected + unexpected + flaky,
    expected,
    unexpected,
    flaky,
    skipped,
    finishedAt: new Date().toISOString(),
  };
}

let exitCode = 0;
try {
  await checked(['run', 'db:seed']);
  await checked(['run', 'staff:bootstrap']);
  await startApp();

  console.log(`[run-e2e] running Playwright suite against ${baseUrl}`);
  const { status, stdout } = await runPlaywright();
  annotateSpecFailures(stdout);

  let summary;
  try {
    summary = summarize(stdout);
  } catch {
    console.error('[run-e2e] could not parse Playwright JSON output; last 2000 chars:');
    console.error(stdout.slice(-2000));
    summary = { baseUrl, executed: 0, error: 'unparseable playwright output' };
  }

  const reportDir = join(process.cwd(), 'tests', 'e2e-report');
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(join(reportDir, 'e2e-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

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
