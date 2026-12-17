import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { dirname } from 'node:path';
import { rm } from 'node:fs/promises';
import { verifyDisposableTarget } from './disposable-target.mjs';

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
const smtpPort = await allocateFreePort();
const baseUrl = `http://127.0.0.1:${appPort}`;

const disk = execFileSync(process.execPath, ['tests/fixtures/init-sqlite.mjs'], { encoding: 'utf8' }).trim();
const secret = () => randomBytes(32).toString('hex');
const env = {
  ...process.env,
  NODE_ENV: 'development',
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
  TEST_BASE_URL: baseUrl,
  SECURITY_TEST_BASE: baseUrl,
  NEXT_PUBLIC_SITE_URL: baseUrl,
  STAFF_BOOTSTRAP_EMAIL: 'staff-test@example.invalid',
  STAFF_BOOTSTRAP_PASSWORD: secret(),
  STAFF_BOOTSTRAP_NAME: 'Disposable staff administrator',
  ADMIN_BOOTSTRAP_EMAIL: 'ci-admin@alaminn.info',
  ADMIN_BOOTSTRAP_PASSWORD: secret(),
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(smtpPort),
  TEST_SMTP_PORT: String(smtpPort),
  SMTP_USER: 'integration',
  SMTP_PASS: 'local-fixture-only',
  EMAIL_FROM: 'ci@example.invalid',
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
    // The application drains in-flight requests on SIGTERM. If it is still
    // alive after the grace period, do not hang the run: kill the group.
    const outcome = await Promise.race([
      stopped.then(() => 'exited'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), STOP_TIMEOUT_MS)),
    ]);
    if (outcome === 'timeout') {
      console.error(`[run-api] application did not exit within ${STOP_TIMEOUT_MS} ms; sending SIGKILL`);
      try { process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
      await stopped;
    }
  }
  app = undefined;
}

async function startApp() {
  app = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'dev', '-p', String(appPort), '--hostname', '127.0.0.1'],
    { env, stdio: 'inherit', detached: true },
  );
  const end = Date.now() + 180_000;
  for (;;) {
    if (app.exitCode !== null || Date.now() > end) {
      throw new Error(`Disposable app did not become ready on ${baseUrl}`);
    }
    if (await verifyDisposableTarget(env.TEST_BASE_URL, env).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

try {
  await checked(['run', 'db:seed']);
  await checked(['run', 'staff:bootstrap']);
  await startApp();
  await checked(['run', 'test:integration']);
  if (process.argv.includes('--security')) {
    await stopApp();
    await startApp();
    await checked(['run', 'security:test']);
  }
} finally {
  await stopApp();
  await rm(dirname(disk), { recursive: true, force: true });
}
