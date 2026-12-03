/**
 * Graceful shutdown — let in-flight requests finish, then release the database.
 * ---------------------------------------------------------------------------
 * Triggered by:
 *   - SIGTERM  (container orchestrators: Kubernetes, Docker stop, PM2 reload)
 *   - SIGINT   (Ctrl-C in dev)
 *
 * On signal:
 *   1. Mark the process as draining (isShuttingDown() flips to true) so the
 *      readiness probe reports 503 and load balancers stop sending new work.
 *   2. Wait for in-flight requests to finish.
 *   3. Disconnect Prisma so the SQLite file handle / MariaDB pool is released
 *      cleanly.
 *   4. Let the process end. A hard backstop exits 1 if shutdown has not
 *      completed within SHUTDOWN_TIMEOUT_MS, so a stuck drain cannot block a
 *      deploy.
 *
 * Why there is no immediate process.exit():
 *   Next.js installs its own SIGTERM/SIGINT handler. It stops accepting new
 *   connections, waits for pending requests and `after()` callbacks, and only
 *   then exits (143 / 130). Exiting first cut in-flight requests off
 *   mid-response — the readiness probe and the proxy saw empty replies during
 *   every deploy. So this module never exits on the normal path: it waits for
 *   the event loop to empty (`beforeExit`), disconnects the database if that
 *   happens, and leaves the exit to Next's handler or to Node's natural exit.
 *   Disconnecting before the drain would break the very requests we are
 *   waiting for, so the disconnect is skipped (and logged) when the loop is
 *   still busy at the end of the drain window. When Next ends the process
 *   itself the disconnect is skipped as well: the operating system releases
 *   the sockets and file handles on exit.
 *
 * The handler is registered with `prependListener` so the drain flag is set
 * before Next's handler starts closing the server, whatever the registration
 * order.
 *
 * Wired into src/instrumentation.ts → register() so handlers are
 * installed exactly once at server boot, before any request is served.
 *
 * NOTE: Next.js may invoke `register()` multiple times in dev (once per
 * runtime); the `installed` guard makes this idempotent.
 */
import { logger } from "./logger";

/** Hard backstop: if shutdown has not completed by then, exit(1) anyway. */
const SHUTDOWN_TIMEOUT_MS = 8_000;
/** How long to wait for in-flight requests before giving up on the disconnect. */
const DRAIN_TIMEOUT_MS = 7_000;

let installed = false;
let shuttingDown = false;

/** True once a SIGTERM/SIGINT has been received and shutdown has begun. */
export function isShuttingDown(): boolean {
  return shuttingDown;
}

/** Test seams. Production callers never pass these. */
export interface ShutdownOverrides {
  disconnectDb?: () => Promise<void>;
  /** Resolves true once in-flight work has finished, false on timeout. */
  waitForDrain?: (ms: number) => Promise<boolean>;
  exit?: (code: number) => void;
  timeouts?: { total?: number; drain?: number };
}

async function disconnectDb(): Promise<void> {
  try {
    // Lazy import so this module doesn't pull Prisma into edge bundles
    // and so tests can stub the db without registering shutdown handlers.
    const { db } = await import("./db");
    await db.$disconnect();
    logger.info("shutdown.db_disconnected");
  } catch (e) {
    logger.warn("shutdown.db_disconnect_failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * Resolves true once Node reports that the event loop has nothing left to do
 * (`beforeExit`), or false after `ms`.
 *
 * `beforeExit` is the only reliable "no in-flight work" signal: polling
 * `getActiveResourcesInfo()` cannot distinguish an idle loop from a loop that
 * is kept alive by the poll timer itself. The timeout timer is unref'd — a
 * ref'd timer would keep the loop alive and `beforeExit` would never fire.
 */
function waitForBeforeExit(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (drained: boolean) => {
      clearTimeout(timer);
      process.off("beforeExit", onBeforeExit);
      resolve(drained);
    };
    const onBeforeExit = () => finish(true);
    const timer = setTimeout(() => finish(false), ms);
    timer.unref?.();
    process.once("beforeExit", onBeforeExit);
  });
}

/**
 * Run the shutdown sequence once. Repeat signals are ignored: the first one
 * owns the sequence and the backstop.
 */
export async function runShutdown(signal: string, overrides: ShutdownOverrides = {}): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  const total = overrides.timeouts?.total ?? SHUTDOWN_TIMEOUT_MS;
  const drain = overrides.timeouts?.drain ?? DRAIN_TIMEOUT_MS;
  const exit = overrides.exit ?? ((code: number) => process.exit(code));
  const disconnect = overrides.disconnectDb ?? disconnectDb;
  const waitForDrain = overrides.waitForDrain ?? waitForBeforeExit;

  logger.info("Shutting down gracefully...", { signal });

  // Force-exit after the timeout regardless of pending work. `unref()` so the
  // timer itself doesn't keep the event loop alive.
  const forceTimer = setTimeout(() => {
    logger.error("shutdown.timeout_exceeded", {
      timeoutMs: total,
    });
    exit(1);
  }, total);
  forceTimer.unref?.();

  const drained = await waitForDrain(drain);
  if (drained) {
    // `beforeExit` means the loop is empty; keep it alive until the database
    // has been released, in case the disconnect settles on microtasks alone.
    const keepAlive = setInterval(() => {}, 1_000);
    try {
      await disconnect();
    } finally {
      clearInterval(keepAlive);
    }
    logger.info("shutdown.complete");
    // No process.exit() here on purpose — see the module comment. The
    // backstop above still applies if something keeps the process alive.
    return;
  }

  // Requests are still running. Releasing the database now would fail them,
  // so leave it to the process exit (or the backstop) instead.
  logger.warn("shutdown.drain_incomplete", { drainTimeoutMs: drain });
}

export function setupShutdownHandlers(): void {
  if (installed) return;
  installed = true;

  const handle = (signal: string) => {
    void runShutdown(signal);
  };
  // `prependListener` puts our handler ahead of Next's so the drain flag is
  // set before Next begins closing the server. Next's handler still runs and
  // normally ends the process once the server is closed.
  process.prependListener("SIGTERM", () => handle("SIGTERM"));
  process.prependListener("SIGINT", () => handle("SIGINT"));

  logger.debug("shutdown.handlers_installed");
}

/**
 * Hard-exit the process with the given code. Used only for FATAL startup
 * failures (e.g. missing required production secrets).
 *
 * Lives in this node-only module so that `process.exit` is never lexically
 * present in `instrumentation.ts` (which is also bundled for the Edge
 * runtime — Edge's static analyzer warns on any `process.exit` usage,
 * even when guarded by runtime checks).
 */
export function fatalExit(code = 1): void {
  process.exit(code);
}

/** Test-only: clear the drain flag and handler guard between cases. */
export function _resetShutdownState(): void {
  shuttingDown = false;
  installed = false;
}
