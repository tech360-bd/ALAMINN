import { NextResponse, type NextRequest } from "next/server";
import { readBackupFreshness, type BackupFreshness } from "@/lib/backup-status";
import { verifyCronAuth } from "@/lib/cron-auth";
import { env } from "@/lib/env";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/backup
 *
 * Scheduled-backup monitor. It performs no backup: `deploy/cron/backup.sh`
 * runs `scripts/release-backup.mjs` (online SQLite backup or MariaDB dump
 * with a scratch restore) and writes a status file afterwards. This endpoint
 * reports whether that file describes a recent artifact that still exists.
 *
 * - 200 `fresh`            the last verified backup is within the age limit
 * - 200 `unconfigured`     no status file configured; backups are manual only
 * - 503 `missing`          scheduled backups are configured but never succeeded
 * - 503 `stale`            the last verified backup is older than the limit
 * - 503 `artifact_missing` the recorded artifact was deleted or is unreachable
 * - 503 `artifact_changed` the artifact no longer matches the recorded size
 * - 503 `invalid`          the status file cannot be trusted
 *
 * A non-200 makes the cron runner exit non-zero, which is the alert.
 *
 * Auth: `x-cron-secret` header or `Authorization: Bearer <CRON_SECRET>`
 * matching `CRON_SECRET`. A `?secret=` query parameter is rejected (401).
 */
function describe(freshness: BackupFreshness, maxAgeHours: number): Record<string, unknown> {
  if (freshness.state === "unconfigured") {
    return { monitored: false, state: freshness.state, maxAgeHours };
  }
  if (freshness.state === "missing") {
    return { monitored: true, state: freshness.state, maxAgeHours };
  }
  if (freshness.state === "invalid") {
    return { monitored: true, state: freshness.state, reason: freshness.reason, maxAgeHours };
  }
  return {
    monitored: true,
    state: freshness.state,
    completedAt: freshness.record.completedAt,
    ageHours: Math.round((freshness.ageMs / 3_600_000) * 10) / 10,
    maxAgeHours,
    provider: freshness.record.provider,
    artifact: freshness.record.artifact,
    bytes: freshness.record.bytes,
    sha256: freshness.record.sha256,
  };
}

export async function GET(request: NextRequest) {
  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      {
        success: false,
        message: "Unauthorized",
        data: null,
        meta: {},
        errors: [auth.error],
      },
      { status: auth.status, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const config = env();
    const maxAgeHours = config.backupMaxAgeHours;
    const freshness = readBackupFreshness({
      statusFile: config.backupStatusFile,
      maxAgeMs: maxAgeHours * 3_600_000,
      now: new Date(),
    });
    const data = describe(freshness, maxAgeHours);
    const healthy = freshness.state === "fresh" || freshness.state === "unconfigured";

    const line = `[cron:backup] state=${freshness.state} performed=false`;
    if (healthy) console.log(line);
    else console.warn(line);

    return NextResponse.json(
      {
        success: healthy,
        message: healthy
          ? freshness.state === "fresh"
            ? "Scheduled backup is recent."
            : "Scheduled backups are not configured; backups are operator-driven."
          : "Scheduled backup is not acceptable.",
        data,
        meta: { checkedAt: new Date().toISOString() },
        errors: healthy ? [] : [freshness.state],
      },
      { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: "Cron job failed",
        data: null,
        meta: {},
        errors: [serverErrorId(error, "cron/backup")],
      },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
