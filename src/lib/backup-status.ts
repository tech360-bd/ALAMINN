/**
 * Scheduled-backup freshness.
 * ---------------------------------------------------------------------------
 * `deploy/cron/backup.sh` writes a small status file after every verified
 * backup (see docs/CRON-AND-BACKUP-SCHEDULE.md). This module reads it so
 * `/api/cron/backup` can answer the only question that matters between
 * backups: is there a recent, verified artifact, and is it still there?
 *
 * The module never touches the database and never performs a backup. Status
 * and artifact paths must be absolute regular files; symlinks are not followed.
 */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";

export type BackupProvider = "sqlite" | "mariadb";

export type BackupStatusRecord = {
  /** When the verified artifact was published (ISO 8601, UTC). */
  completedAt: string;
  /** Absolute path of the published artifact. */
  artifact: string;
  /** Size of the artifact in bytes at publication time. */
  bytes: number;
  /** Lowercase hex SHA-256 of the artifact. */
  sha256: string;
  provider: BackupProvider;
};

export type BackupFreshness =
  /** No status file is configured: backups are operator-driven only. */
  | { state: "unconfigured" }
  /** Configured, but the scheduled backup has never written a status file. */
  | { state: "missing" }
  /** The status file exists but cannot be trusted. */
  | { state: "invalid"; reason: string }
  | {
      state: "fresh" | "stale" | "artifact_missing" | "artifact_changed";
      record: BackupStatusRecord;
      ageMs: number;
      maxAgeMs: number;
      /** Why the artifact was rejected (only set for `artifact_changed`). */
      reason?: string;
    };

/** A status file larger than this is a misconfiguration, not a status file. */
export const BACKUP_STATUS_MAX_BYTES = 16 * 1024;

/** Clock skew tolerated before a future timestamp is reported as a fault. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Parse a status file. Returns null for anything that is not a valid record. */
export function parseBackupStatus(raw: string): BackupStatusRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;

  if (typeof value.completedAt !== "string" || Number.isNaN(Date.parse(value.completedAt))) return null;
  if (typeof value.artifact !== "string" || !value.artifact.startsWith("/")) return null;
  if (typeof value.bytes !== "number" || !Number.isInteger(value.bytes) || value.bytes <= 0) return null;
  if (typeof value.sha256 !== "string" || !SHA256_HEX.test(value.sha256)) return null;
  if (value.provider !== "sqlite" && value.provider !== "mariadb") return null;

  return {
    completedAt: new Date(value.completedAt).toISOString(),
    artifact: value.artifact,
    bytes: value.bytes,
    sha256: value.sha256,
    provider: value.provider,
  };
}

/**
 * Compute the SHA-256 hex digest of a regular file in bounded chunks.
 * Returns null when the file cannot be opened/read or is not a regular file.
 * A one-byte overflow read detects a file that grew past `expectedBytes`.
 */
export function hashBackupArtifact(
  path: string,
  expectedBytes: number,
): string | null {
  let fd: number | null = null;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    const info = fstatSync(fd);
    if (!info.isFile() || info.size !== expectedBytes) return null;
    const hash = createHash("sha256");
    const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, Math.max(1, expectedBytes + 1)));
    let total = 0;
    for (;;) {
      const want = Math.min(buffer.length, expectedBytes + 1 - total);
      if (want <= 0) break;
      const read = readSync(fd, buffer, 0, want, total);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
      total += read;
      if (total > expectedBytes) return null;
    }
    return total === expectedBytes ? hash.digest("hex") : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* already closed */ }
    }
  }
}

/**
 * Decide whether a parsed record describes an acceptable backup.
 * `artifactBytes` is the artifact's current size, or null when it cannot be
 * stat'ed (deleted, unreadable, different mount). `artifactSha256`, when
 * supplied, is checked against the published digest so same-size corruption
 * or tampering cannot be reported as a fresh backup.
 */
export function evaluateBackupFreshness(input: {
  record: BackupStatusRecord;
  now: Date;
  maxAgeMs: number;
  artifactBytes: number | null;
  artifactSha256?: string | null;
}): BackupFreshness {
  const { record, now, maxAgeMs, artifactBytes, artifactSha256 } = input;
  const ageMs = now.getTime() - Date.parse(record.completedAt);

  if (artifactBytes === null) return { state: "artifact_missing", record, ageMs, maxAgeMs };
  if (artifactBytes !== record.bytes) {
    return { state: "artifact_changed", record, ageMs, maxAgeMs, reason: "artifact size differs from published status" };
  }
  if (artifactSha256 !== undefined && artifactSha256 !== record.sha256) {
    return { state: "artifact_changed", record, ageMs, maxAgeMs, reason: "artifact sha256 differs from published status" };
  }
  return { state: ageMs > maxAgeMs ? "stale" : "fresh", record, ageMs, maxAgeMs };
}

export type SmallFileRead =
  | { ok: true; text: string }
  | { ok: false; reason: "not_a_regular_file" | "too_large" | "unreadable"; code?: string };

/**
 * Read a small regular file without a check-then-read race.
 *
 * The file is opened once and both the size check and the read use that
 * descriptor, so a writer cannot swap or grow the file between them. The read
 * itself stops one byte past `maxBytes`, so a file that grows after the size
 * check is still refused. `O_NONBLOCK` keeps a FIFO at this path from blocking
 * the caller; it has no effect on regular files.
 */
export function readSmallFile(path: string, maxBytes: number): SmallFileRead {
  let fd: number | null = null;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const info = fstatSync(fd);
    if (!info.isFile()) return { ok: false, reason: "not_a_regular_file" };
    if (info.size > maxBytes) return { ok: false, reason: "too_large" };

    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const read = readSync(fd, buffer, offset, buffer.length - offset, offset);
      if (read === 0) break;
      offset += read;
    }
    if (offset > maxBytes) return { ok: false, reason: "too_large" };
    return { ok: true, text: buffer.subarray(0, offset).toString("utf8") };
  } catch (error) {
    return { ok: false, reason: "unreadable", code: (error as NodeJS.ErrnoException).code };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // The descriptor is already closed; nothing else to release.
      }
    }
  }
}

/** Read the status file and evaluate it. Never throws. */
export function readBackupFreshness(input: {
  statusFile: string | null;
  maxAgeMs: number;
  now: Date;
}): BackupFreshness {
  const { statusFile, maxAgeMs, now } = input;
  if (!statusFile) return { state: "unconfigured" };

  const file = readSmallFile(statusFile, BACKUP_STATUS_MAX_BYTES);
  if (!file.ok) {
    if (file.reason === "unreadable" && file.code === "ENOENT") return { state: "missing" };
    if (file.reason === "unreadable") {
      return { state: "invalid", reason: `status file is not readable (${file.code ?? "unknown error"})` };
    }
    return { state: "invalid", reason: "status file is not a small regular file" };
  }
  const raw = file.text;

  const record = parseBackupStatus(raw);
  if (!record) return { state: "invalid", reason: "status file is not a backup status record" };
  if (Date.parse(record.completedAt) > now.getTime() + FUTURE_TOLERANCE_MS) {
    return { state: "invalid", reason: "completedAt is in the future" };
  }

  let artifactBytes: number | null = null;
  let artifactSha256: string | null = null;
  try {
    // Do not follow symlinks: only a regular published artifact is acceptable.
    const info = lstatSync(record.artifact);
    if (!info.isFile()) {
      return { state: "invalid", reason: "backup artifact is not a regular file" };
    }
    artifactBytes = info.size;
    artifactSha256 = hashBackupArtifact(record.artifact, info.size);
  } catch {
    artifactBytes = null;
    artifactSha256 = null;
  }
  if (artifactSha256 === null && artifactBytes !== null) {
    return { state: "artifact_changed", record, ageMs: now.getTime() - Date.parse(record.completedAt), maxAgeMs, reason: "backup artifact cannot be verified" };
  }

  return evaluateBackupFreshness({ record, now, maxAgeMs, artifactBytes, artifactSha256 });
}
