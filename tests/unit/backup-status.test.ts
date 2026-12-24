import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Scheduled-backup freshness: the pure evaluation, the status-file reader and
 * the /api/cron/backup contract (200 only for a recent, intact artifact).
 */

const config = vi.hoisted(() => ({
  statusFile: null as string | null,
  maxAgeHours: 30,
}));

vi.mock("@/lib/env", () => ({
  env: () => ({ backupStatusFile: config.statusFile, backupMaxAgeHours: config.maxAgeHours }),
}));

import { GET } from "@/app/api/cron/backup/route";
import {
  BACKUP_STATUS_MAX_BYTES,
  evaluateBackupFreshness,
  parseBackupStatus,
  readBackupFreshness,
  readSmallFile,
  type BackupStatusRecord,
} from "@/lib/backup-status";

const SECRET = "unit-test-cron-secret-0123456789abcdef";
const HOUR = 3_600_000;
const ARTIFACT_CONTENT = Buffer.alloc(4096, 1);
const SHA = createHash("sha256").update(ARTIFACT_CONTENT).digest("hex");

const record = (overrides: Partial<BackupStatusRecord> = {}): BackupStatusRecord => ({
  completedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
  artifact: "/srv/backups/alaminn-info-backup-20260101T000000Z.sqlite",
  bytes: 4096,
  sha256: SHA,
  provider: "sqlite",
  ...overrides,
});

let root: string;
let artifact: string;
let statusFile: string;

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  root = mkdtempSync(join(tmpdir(), "alaminn-backup-status-"));
  artifact = join(root, "alaminn-info-backup-20260101T000000Z.sqlite");
  statusFile = join(root, ".last-success.json");
  config.statusFile = statusFile;
  config.maxAgeHours = 30;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  delete process.env.CRON_SECRET;
});

const writeArtifact = (bytes = 4096) =>
  writeFileSync(artifact, bytes === ARTIFACT_CONTENT.length ? ARTIFACT_CONTENT : Buffer.alloc(bytes, 1));
const writeStatus = (value: unknown) =>
  writeFileSync(statusFile, typeof value === "string" ? value : JSON.stringify(value));

const request = (options: { query?: string; header?: boolean } = {}) =>
  new NextRequest(`http://127.0.0.1:3056/api/cron/backup${options.query ?? ""}`, {
    headers: options.header === false ? {} : { "x-cron-secret": SECRET },
  });

describe("parseBackupStatus", () => {
  it("accepts a complete record", () => {
    // One record for both sides: `record()` stamps the current time, and two
    // calls a millisecond apart are not equal.
    const status = record();
    const parsed = parseBackupStatus(JSON.stringify(status));
    expect(parsed).toEqual(status);
  });

  it.each([
    ["not JSON", "{nope"],
    ["a JSON array", "[]"],
    ["a relative artifact path", JSON.stringify(record({ artifact: "backups/x.sqlite" }))],
    ["a zero size", JSON.stringify(record({ bytes: 0 }))],
    ["a fractional size", JSON.stringify(record({ bytes: 1.5 }))],
    ["a short digest", JSON.stringify(record({ sha256: "abc" }))],
    ["an uppercase digest", JSON.stringify(record({ sha256: "A".repeat(64) }))],
    ["an unparsable date", JSON.stringify(record({ completedAt: "yesterday" }))],
    ["an unknown provider", JSON.stringify(record({ provider: "postgres" as never }))],
    ["a missing field", JSON.stringify({ completedAt: record().completedAt })],
  ])("rejects %s", (_label, raw) => {
    expect(parseBackupStatus(raw)).toBeNull();
  });
});

describe("evaluateBackupFreshness", () => {
  const now = new Date("2026-01-02T00:00:00Z");

  it("is fresh inside the age limit and stale outside it", () => {
    const inside = record({ completedAt: new Date(now.getTime() - 29 * HOUR).toISOString() });
    const outside = record({ completedAt: new Date(now.getTime() - 31 * HOUR).toISOString() });

    expect(evaluateBackupFreshness({ record: inside, now, maxAgeMs: 30 * HOUR, artifactBytes: 4096 })).toMatchObject({
      state: "fresh",
      ageMs: 29 * HOUR,
    });
    expect(evaluateBackupFreshness({ record: outside, now, maxAgeMs: 30 * HOUR, artifactBytes: 4096 })).toMatchObject({
      state: "stale",
      ageMs: 31 * HOUR,
    });
  });

  it("treats exactly the age limit as fresh", () => {
    const exact = record({ completedAt: new Date(now.getTime() - 30 * HOUR).toISOString() });
    expect(
      evaluateBackupFreshness({ record: exact, now, maxAgeMs: 30 * HOUR, artifactBytes: 4096 }),
    ).toMatchObject({ state: "fresh" });
  });

  it("reports a deleted or resized artifact before considering its age", () => {
    const old = record({ completedAt: new Date(now.getTime() - 99 * HOUR).toISOString() });
    expect(evaluateBackupFreshness({ record: old, now, maxAgeMs: 30 * HOUR, artifactBytes: null })).toMatchObject({
      state: "artifact_missing",
    });
    expect(evaluateBackupFreshness({ record: old, now, maxAgeMs: 30 * HOUR, artifactBytes: 1 })).toMatchObject({
      state: "artifact_changed",
    });
  });

  it("rejects a same-size artifact whose sha256 differs from the published record", () => {
    const fresh = record({ completedAt: now.toISOString() });
    expect(
      evaluateBackupFreshness({ record: fresh, now, maxAgeMs: 30 * HOUR, artifactBytes: 4096, artifactSha256: SHA }),
    ).toMatchObject({ state: "fresh" });
    expect(
      evaluateBackupFreshness({ record: fresh, now, maxAgeMs: 30 * HOUR, artifactBytes: 4096, artifactSha256: "0".repeat(64) }),
    ).toMatchObject({ state: "artifact_changed", reason: expect.stringContaining("sha256") });
  });
});

describe("readSmallFile", () => {
  it("reads a small regular file in full", () => {
    writeFileSync(statusFile, "{\"ok\":true}");
    expect(readSmallFile(statusFile, 64)).toEqual({ ok: true, text: "{\"ok\":true}" });
    expect(readSmallFile(statusFile, 11)).toEqual({ ok: true, text: "{\"ok\":true}" });
  });

  it("refuses a file larger than the limit without reading past it", () => {
    writeFileSync(statusFile, "x".repeat(100));
    expect(readSmallFile(statusFile, 99)).toEqual({ ok: false, reason: "too_large" });
    expect(readSmallFile(statusFile, 10)).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuses a directory and reports a missing path as unreadable", () => {
    mkdirSync(statusFile);
    expect(readSmallFile(statusFile, 64)).toEqual({ ok: false, reason: "not_a_regular_file" });
    expect(readSmallFile(join(root, "absent.json"), 64)).toEqual({ ok: false, reason: "unreadable", code: "ENOENT" });
  });

  // A FIFO would block a plain open(2) until a writer appears; the reader must not hang.
  it.skipIf(process.platform === "win32")("refuses a FIFO without blocking", () => {
    execFileSync("mkfifo", [statusFile]);
    expect(readSmallFile(statusFile, 64)).toEqual({ ok: false, reason: "not_a_regular_file" });
  });

  it("is the reader the status file uses, with the documented cap", () => {
    writeFileSync(statusFile, "x".repeat(BACKUP_STATUS_MAX_BYTES + 1));
    expect(readSmallFile(statusFile, BACKUP_STATUS_MAX_BYTES)).toEqual({ ok: false, reason: "too_large" });
  });
});

describe("readBackupFreshness", () => {
  const read = () => readBackupFreshness({ statusFile, maxAgeMs: 30 * HOUR, now: new Date() });

  it("is unconfigured without a status file path", () => {
    expect(readBackupFreshness({ statusFile: null, maxAgeMs: HOUR, now: new Date() })).toEqual({ state: "unconfigured" });
    expect(readBackupFreshness({ statusFile: "", maxAgeMs: HOUR, now: new Date() })).toEqual({ state: "unconfigured" });
  });

  it("is missing when the scheduled backup has never written a status file", () => {
    expect(read()).toEqual({ state: "missing" });
  });

  it("is fresh when the recorded artifact is present and recent", () => {
    writeArtifact();
    writeStatus(record({ artifact, bytes: 4096 }));
    expect(read()).toMatchObject({ state: "fresh", record: { artifact, provider: "sqlite" } });
  });

  it("is stale when the artifact is older than the limit", () => {
    writeArtifact();
    writeStatus(record({ artifact, completedAt: new Date(Date.now() - 40 * HOUR).toISOString() }));
    expect(read()).toMatchObject({ state: "stale" });
  });

  it("is artifact_missing when the artifact was deleted", () => {
    writeStatus(record({ artifact }));
    expect(read()).toMatchObject({ state: "artifact_missing" });
  });

  it("is artifact_changed when the artifact no longer matches the recorded size", () => {
    writeArtifact(4096);
    writeStatus(record({ artifact, bytes: 4096 }));
    truncateSync(artifact, 100);
    expect(read()).toMatchObject({ state: "artifact_changed" });
  });

  it.each([
    ["malformed JSON", "{nope", "status file is not a backup status record"],
    ["an oversized file", "x".repeat(17 * 1024), "status file is not a small regular file"],
    ["a future timestamp", JSON.stringify(record({ completedAt: new Date(Date.now() + HOUR).toISOString() })), "completedAt is in the future"],
  ])("is invalid for %s", (_label, content, reason) => {
    writeStatus(content);
    expect(read()).toEqual({ state: "invalid", reason });
  });

  it("is invalid when the path is a directory", () => {
    mkdirSync(statusFile);
    expect(read()).toMatchObject({ state: "invalid" });
  });

  it.skipIf(process.platform === "win32")("is invalid, and never blocks, when the path is a FIFO", () => {
    execFileSync("mkfifo", [statusFile]);
    expect(read()).toMatchObject({ state: "invalid" });
  });
});

describe("GET /api/cron/backup", () => {
  it("rejects a request without the cron secret", async () => {
    const response = await GET(request({ header: false }));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects the query-string secret that the runner must never use", async () => {
    const response = await GET(request({ query: `?secret=${SECRET}`, header: false }));
    expect(response.status).toBe(401);
  });

  it("fails closed when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    const response = await GET(request());
    expect(response.status).toBe(503);
  });

  it("reports an unconfigured monitor as 200 and performs no backup", async () => {
    config.statusFile = null;
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = (await response.json()) as { success: boolean; data: Record<string, unknown> };
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({ monitored: false, state: "unconfigured" });
  });

  it("returns the verified artifact details for a fresh backup", async () => {
    writeArtifact();
    writeStatus(record({ artifact }));

    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = (await response.json()) as { success: boolean; data: Record<string, unknown>; errors: string[] };
    expect(body.success).toBe(true);
    expect(body.errors).toEqual([]);
    expect(body.data).toMatchObject({
      monitored: true,
      state: "fresh",
      artifact,
      bytes: 4096,
      sha256: SHA,
      provider: "sqlite",
      maxAgeHours: 30,
    });
    expect(body.data.ageHours).toBeGreaterThanOrEqual(1.9);
    expect(body.data.ageHours).toBeLessThanOrEqual(2.1);
  });

  it.each([
    ["missing", () => {}, "missing"],
    [
      "stale",
      () => {
        writeArtifact();
        writeStatus(record({ artifact, completedAt: new Date(Date.now() - 40 * HOUR).toISOString() }));
      },
      "stale",
    ],
    ["artifact_missing", () => writeStatus(record({ artifact })), "artifact_missing"],
    [
      "invalid",
      () => {
        writeArtifact();
        writeStatus("{nope");
      },
      "invalid",
    ],
  ])("answers 503 for a %s backup so the scheduler can alert", async (_label, arrange, state) => {
    arrange();

    const response = await GET(request());
    expect(response.status).toBe(503);
    const body = (await response.json()) as { success: boolean; data: Record<string, unknown>; errors: string[] };
    expect(body.success).toBe(false);
    expect(body.data.state).toBe(state);
    expect(body.errors).toEqual([state]);
  });

  it("answers 503 when a same-size artifact was modified after publication", async () => {
    writeArtifact();
    writeStatus(record({ artifact }));
    // Flip one byte without changing the size or the status record.
    writeFileSync(artifact, "X" + readFileSync(artifact, "utf8").slice(1));

    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(((await response.json()) as { data: { state: string } }).data.state).toBe("artifact_changed");
  });

  it("rejects symlink artifacts and truncated artifacts", async () => {
    writeArtifact();
    const link = join(root, "link.sqlite");
    symlinkSync(artifact, link);
    writeStatus(record({ artifact: link }));
    expect((await GET(request())).status).toBe(503);

    writeStatus(record({ artifact }));
    truncateSync(artifact, 100);
    const res = await GET(request());
    expect(res.status).toBe(503);
    expect(((await res.json()) as { data: { state: string } }).data.state).toBe("artifact_changed");
  });

  it("honours BACKUP_MAX_AGE_HOURS", async () => {
    writeArtifact();
    writeStatus(record({ artifact, completedAt: new Date(Date.now() - 2 * HOUR).toISOString() }));
    config.maxAgeHours = 1;

    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(((await response.json()) as { data: { state: string } }).data.state).toBe("stale");
  });
});
