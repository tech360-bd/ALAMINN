import { describe, expect, it, vi } from "vitest";

import { isTransientDbError, withDbRetry } from "@/lib/db-retry";

const prismaError = (code: string, message = "boom") =>
  Object.assign(new Error(message), { code, clientVersion: "7.10.1" });

describe("isTransientDbError", () => {
  it("classifies lock and timeout errors as transient", () => {
    expect(isTransientDbError(prismaError("P1008", "Operation has timed out"))).toBe(true);
    expect(isTransientDbError(prismaError("P2024", "Timed out fetching a new connection"))).toBe(true);
    expect(isTransientDbError(prismaError("P2034", "Transaction failed due to a write conflict"))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error("failed"), { code: "ERR_SQLITE_ERROR", errstr: "database is locked" }))).toBe(true);
    expect(
      isTransientDbError(
        Object.assign(new Error("Operation has timed out"), {
          code: "P1008",
          driverAdapterError: { name: "SocketTimeout", message: "SocketTimeout" },
        }),
      ),
    ).toBe(true);
  });

  it("does not classify constraint, validation or unknown errors as transient", () => {
    expect(isTransientDbError(prismaError("P2002", "Unique constraint failed on the fields: (`email`)"))).toBe(false);
    expect(isTransientDbError(prismaError("P2025", "Record not found"))).toBe(false);
    expect(isTransientDbError(new Error("connection refused"))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
    expect(isTransientDbError(undefined)).toBe(false);
    expect(isTransientDbError("database is locked")).toBe(false);
  });
});

describe("withDbRetry", () => {
  it("returns the first successful result without retrying", async () => {
    const operation = vi.fn(async () => "ok");
    await expect(withDbRetry(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("retries transient errors until the operation succeeds", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(prismaError("P1008", "Operation has timed out"))
      .mockRejectedValueOnce(Object.assign(new Error("failed"), { errstr: "database is locked" }))
      .mockResolvedValue("ok");

    await expect(withDbRetry(operation, { baseDelayMs: 1 })).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("rethrows non-transient errors immediately", async () => {
    const error = prismaError("P2002");
    const operation = vi.fn(async () => {
      throw error;
    });

    await expect(withDbRetry(operation, { baseDelayMs: 1 })).rejects.toBe(error);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("gives up after the configured number of attempts", async () => {
    const error = prismaError("P1008");
    const operation = vi.fn(async () => {
      throw error;
    });

    await expect(withDbRetry(operation, { attempts: 3, baseDelayMs: 1 })).rejects.toBe(error);
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("treats attempts below one as a single attempt", async () => {
    const error = prismaError("P1008");
    const operation = vi.fn(async () => {
      throw error;
    });

    await expect(withDbRetry(operation, { attempts: 0 })).rejects.toBe(error);
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
