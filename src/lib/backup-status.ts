/**
 * Scheduled-backup freshness.
 * ---------------------------------------------------------------------------
 * `deploy/cron/backup.sh` writes a small status file after every verified
 * backup (see docs/CRON-AND-BACKUP-SCHEDULE.md). This module reads it so
 * `/api/cron/backup` can answer the only question that matters between
 * backups: is there a recent, verified artifact, and is it still there?
 *
 * The module never touches the database and never performs a backup.
 */
import { readFileSync, statSync } from "node:fs";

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
 * Decide whether a parsed record describes an acceptable backup.
 * `artifactBytes` is the artifact's current size, or null when it cannot be
 * stat'ed (deleted, unreadable, different mount).
 */
export function evaluateBackupFreshness(input: {
  record: BackupStatusRecord;
  now: Date;
  maxAgeMs: number;
  artifactBytes: number | null;
}): BackupFreshness {
  const { record, now, maxAgeMs, artifactBytes } = input;
  const ageMs = now.getTime() - Date.parse(record.completedAt);

  if (artifactBytes === null) return { state: "artifact_missing", record, ageMs, maxAgeMs };
  if (artifactBytes !== record.bytes) return { state: "artifact_changed", record, ageMs, maxAgeMs };
  return { state: ageMs > maxAgeMs ? "stale" : "fresh", record, ageMs, maxAgeMs };
}

/** Read the status file and evaluate it. Never throws. */
export function readBackupFreshness(input: {
  statusFile: string | null;
  maxAgeMs: number;
  now: Date;
}): BackupFreshness {
  const { statusFile, maxAgeMs, now } = input;
  if (!statusFile) return { state: "unconfigured" };

  let raw: string;
  try {
    const info = statSync(statusFile);
    if (!info.isFile() || info.size > BACKUP_STATUS_MAX_BYTES) {
      return { state: "invalid", reason: "status file is not a small regular file" };
    }
    raw = readFileSync(statusFile, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "missing" };
    return { state: "invalid", reason: `status file is not readable (${code ?? "unknown error"})` };
  }

  const record = parseBackupStatus(raw);
  if (!record) return { state: "invalid", reason: "status file is not a backup status record" };
  if (Date.parse(record.completedAt) > now.getTime() + FUTURE_TOLERANCE_MS) {
    return { state: "invalid", reason: "completedAt is in the future" };
  }

  let artifactBytes: number | null = null;
  try {
    artifactBytes = statSync(record.artifact).size;
  } catch {
    artifactBytes = null;
  }

  return evaluateBackupFreshness({ record, now, maxAgeMs, artifactBytes });
}
