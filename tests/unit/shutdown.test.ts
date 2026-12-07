import { afterEach, describe, expect, it, vi } from "vitest";

import { _resetShutdownState, isShuttingDown, runShutdown, setupShutdownHandlers } from "@/lib/shutdown";

afterEach(() => {
  _resetShutdownState();
  vi.restoreAllMocks();
});

describe("graceful shutdown sequence", () => {
  it("finishes in-flight requests before releasing the database and does not exit", async () => {
    const order: string[] = [];
    const exit = vi.fn();

    await runShutdown("SIGTERM", {
      waitForDrain: async () => {
        order.push("drain");
        return true;
      },
      disconnectDb: async () => {
        order.push("disconnect");
      },
      exit,
    });

    expect(order).toEqual(["drain", "disconnect"]);
    expect(exit).not.toHaveBeenCalled();
    expect(isShuttingDown()).toBe(true);
  });

  it("ignores repeat signals", async () => {
    const disconnectDb = vi.fn(async () => {});
    const overrides = { waitForDrain: async () => true, disconnectDb, exit: vi.fn() };

    await Promise.all([runShutdown("SIGTERM", overrides), runShutdown("SIGTERM", overrides)]);

    expect(disconnectDb).toHaveBeenCalledTimes(1);
  });

  it("keeps the database connected while requests are still running", async () => {
    const disconnectDb = vi.fn(async () => {});
    const exit = vi.fn();

    await runShutdown("SIGINT", { waitForDrain: async () => false, disconnectDb, exit });

    expect(disconnectDb).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
    expect(isShuttingDown()).toBe(true);
  });

  it("force-exits 1 when shutdown exceeds the timeout", async () => {
    const exit = vi.fn();

    // `waitForDrain` never settles, so only the backstop can end this.
    void runShutdown("SIGTERM", {
      waitForDrain: () => new Promise<boolean>(() => {}),
      disconnectDb: async () => {},
      exit,
      timeouts: { total: 40, drain: 1_000 },
    });

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("installs one prepended handler per signal, exactly once", () => {
    const before = { term: process.listeners("SIGTERM"), int: process.listeners("SIGINT") };

    setupShutdownHandlers();
    setupShutdownHandlers();

    const term = process.listeners("SIGTERM");
    const int = process.listeners("SIGINT");
    expect(term).toHaveLength(before.term.length + 1);
    expect(int).toHaveLength(before.int.length + 1);
    // Prepended: ours runs before any handler registered earlier (Next's).
    expect(before.term).not.toContain(term[0]);
    expect(before.int).not.toContain(int[0]);

    process.removeListener("SIGTERM", term[0]);
    process.removeListener("SIGINT", int[0]);
    expect(process.listeners("SIGTERM")).toHaveLength(before.term.length);
    expect(process.listeners("SIGINT")).toHaveLength(before.int.length);
  });
});
