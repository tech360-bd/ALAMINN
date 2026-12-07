import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { describe, expect, it } from "vitest";

/**
 * Black-box checks of the SIGTERM path against a real process: an in-flight
 * request must finish, and the process must end without being killed.
 */

interface Child {
  process: ChildProcess;
  ready: Promise<number>;
  output: () => string;
}

function startChild(mode: "next-like" | "close-only" | "plain", holdMs: number): Child {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/fixtures/shutdown-child.mts", mode, String(holdMs)],
    {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      // LOG_LEVEL is pinned: the assertions below read the shutdown log lines,
      // and the surrounding environment (CI sets LOG_LEVEL=warn) must not
      // decide whether they are emitted.
      env: { ...process.env, NODE_ENV: "development", LOG_LEVEL: "info" },
    },
  );
  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const ready = new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`child did not start: ${output}`)), 30_000);
    const onData = () => {
      const match = /READY (\d+)/.exec(output);
      if (!match) return;
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.off("exit", onExit);
      resolve(Number(match[1]));
    };
    const onExit = (code: number | null) => {
      clearTimeout(timer);
      reject(new Error(`child exited early (${code}): ${output}`));
    };
    child.stdout?.on("data", onData);
    child.once("exit", onExit);
  });
  return { process: child, ready, output: () => output };
}

async function waitForExit(child: Child, ms: number): Promise<number | null> {
  const exited = once(child.process, "exit");
  const timeout = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms));
  const result = await Promise.race([exited, timeout]);
  if (result === "timeout") {
    child.process.kill("SIGKILL");
    return null;
  }
  return result[0];
}

describe("SIGTERM while a request is in flight", () => {
  it("lets the request finish and lets the Next.js-style handler end the process", async () => {
    const child = startChild("next-like", 900);
    const port = await child.ready;

    const pending = fetch(`http://127.0.0.1:${port}/slow`, { signal: AbortSignal.timeout(20_000) });
    await new Promise((resolve) => setTimeout(resolve, 200));
    child.process.kill("SIGTERM");

    const response = await pending;
    expect(response.status).toBe(200);
    const body = (await response.json()) as { finished: boolean; drainingAtStart: boolean; drainingAtEnd: boolean };
    expect(body.finished).toBe(true);
    // The drain flag is set before the handler runs, so the in-flight request
    // can see that the process is shutting down.
    expect(body.drainingAtStart).toBe(false);
    expect(body.drainingAtEnd).toBe(true);

    expect(await waitForExit(child, 20_000)).toBe(143);
    expect(child.output()).toContain("SERVER_CLOSED SIGTERM");
  }, 60_000);

  it("finishes the request, disconnects, then exits on its own when no handler exits", async () => {
    const child = startChild("close-only", 700);
    const port = await child.ready;

    const pending = fetch(`http://127.0.0.1:${port}/slow`, { signal: AbortSignal.timeout(20_000) });
    await new Promise((resolve) => setTimeout(resolve, 200));
    child.process.kill("SIGTERM");

    const response = await pending;
    expect(response.status).toBe(200);
    expect(((await response.json()) as { finished: boolean }).finished).toBe(true);

    expect(await waitForExit(child, 20_000)).toBe(0);
    const output = child.output();
    expect(output).toContain("Shutting down gracefully");
    expect(output).toContain("shutdown.complete");
    expect(output).not.toContain("shutdown.timeout_exceeded");
  }, 60_000);

  it("gives up with exit code 1 when a request never finishes", async () => {
    const child = startChild("plain", 60_000);
    const port = await child.ready;

    const pending = fetch(`http://127.0.0.1:${port}/slow`, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const startedAt = Date.now();
    child.process.kill("SIGTERM");

    expect(await waitForExit(child, 20_000)).toBe(1);
    const elapsed = Date.now() - startedAt;
    // The backstop is 8 s; allow for process start-up jitter, not for a
    // second, much longer timeout.
    expect(elapsed).toBeGreaterThan(7_000);
    expect(elapsed).toBeLessThan(15_000);
    const output = child.output();
    expect(output).toContain("shutdown.drain_incomplete");
    expect(output).toContain("shutdown.timeout_exceeded");
    await pending;
  }, 60_000);
});
