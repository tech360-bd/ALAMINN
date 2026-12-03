# Cron schedule and scheduled backups

Operational reference for the `/api/cron/*` endpoints and for the scheduled
database backup.

- The schedule itself is `deploy/cron/alaminn.crontab`. It is the single
  source of truth: `tests/unit/cron-schedule.test.ts` fails when a cron route
  is neither scheduled there nor listed here with a reason.
- Backup targets, approval, restore and recovery stay governed by
  `docs/PHASE-5-DATABASE.md`. Nothing on this page weakens those rules.

## What runs

Times are the host's local time.

| Job | Schedule | What it does | Timeout |
| --- | --- | --- | --- |
| `agent-workflows` | every minute | Drains one durable AI workflow job and reconciles expired worker leases. | 120 s |
| `email-queue` | every minute | Drains the newsletter campaign queue and the durable transactional email queue (at most 45 s of the route's 60 s). | 75 s |
| `social-publish` | every minute | Publishes approved posts whose scheduled time has passed (atomic claims, no blind retries). | 120 s |
| `automation-queue` | every 15 minutes | Advances due email-sequence enrollments (consent-checked sends). | 120 s |
| `health-monitor` | every 5 minutes | Pings `/api/health` and any sibling mini-service whose `MINI_SERVICE_*_URL` is set. Unconfigured siblings are reported `not_configured` and not counted; reports `degraded` (HTTP 200) while a configured target is down. See `docs/MINI-SERVICES.md`. | 30 s |
| `backup` | every 6 hours at :30 | Reports whether the last scheduled backup is recent and still present. Performs no backup. | 30 s |
| `session-cleanup` | daily 03:15 | Deletes expired staff sessions, sessions of deactivated accounts, used or expired reset codes and expired reset tokens. | 120 s |
| `temp-cleanup` | daily 04:00 | Deletes files older than 24 hours in `storage/temporary/`. | 300 s |
| `phd-deadlines` | daily 06:00 | Lists research-project deadlines in the next 7 days. | 300 s |
| `scholarship-deadlines` | daily 06:00 | Lists scholarship deadlines in the next 7 days. | 300 s |
| `data-verification` | Monday 03:00 | Aggregates content counts and flags entries not updated for 30 days. | 300 s |
| `aeo-weekly` | Monday 04:00 | Citation check against the configured provider; refreshes the `llms.txt` index. | 300 s |
| `higher-study-monitor` | Monday 04:00 | Weekly source-monitoring cycle. No catalogue row is mutated; changes go to the review queue. | 1800 s |
| `university-intelligence` | Monday 05:30 | Weekly intelligence cycle, review queue only. Shares a run lock with `higher-study-monitor`, which skips a run started less than two hours earlier — hence the 90-minute gap. | 1800 s |
| `audit-log-prune` | Sunday 04:30 | Prunes audit, analytics and health-snapshot rows past the retention window. | 300 s |

Not scheduled, because they do no work:

- `notification-queue` — returns a fixed zero-state summary; there is no
  durable notification queue to drain.
- `referral-retry` — counts the referral backlog and retries nothing.
- `sitemap-generate` — the sitemap is generated at build time; rebuild and
  redeploy to refresh it.

## Install

The crontab calls `deploy/cron/run-cron.sh <job> [timeout]`, which sends one
`GET /api/cron/<job>` to the loopback application port.

On the PM2 host used by `.github/workflows/deploy.yml` (`/home/alamin/alaminn`,
port 3056), once, as the application user:

```sh
APP_DIR=/home/alamin/alaminn
mkdir -p "$APP_DIR/cron"
cp deploy/cron/run-cron.sh deploy/cron/backup.sh "$APP_DIR/cron/"
crontab deploy/cron/alaminn.crontab
crontab -l
```

`deploy/install.sh` does the same for the systemd host (step 10) and renders
`ALAMINN_APP_DIR`, `ALAMINN_ENV_FILE` and `ALAMINN_CRON_BASE_URL` for it.

For cPanel or any host that can only reach the public origin, point the
runner at it explicitly — it refuses a non-loopback origin by default:

```sh
ALAMINN_CRON_ALLOW_REMOTE=1 ALAMINN_CRON_BASE_URL=https://alaminn.info \
ALAMINN_ENV_FILE=/home/USER/.alaminn-cron.env \
  /home/USER/alaminn/cron/run-cron.sh email-queue 75
```

Keep that environment file outside the web root, mode `600`, containing only
`CRON_SECRET="…"`.

### How the secret is handled

- `CRON_SECRET` is read from the environment file as data. The file is never
  sourced as shell code.
- The header is passed to `curl` in a config on stdin (`curl --config -`), so
  the secret is not in the URL, the process list or any proxy access log.
- The runner accepts a loopback base URL only, unless
  `ALAMINN_CRON_ALLOW_REMOTE=1` is set for an `https` origin.
- A `?secret=` query parameter is rejected by the application (401).

### Output and alerts

- Successful runs write one line to syslog (`logger -t alaminn-cron`) and
  print nothing. Set `ALAMINN_CRON_VERBOSE=1` to also print them. On a host
  without `logger`, every line goes to stderr instead.
- A non-2xx response, a transport error or a timeout exits non-zero, logs at
  `user.err` and prints the response body to stderr. Set `MAILTO` in the
  crontab to receive those as mail.
- `flock` prevents a slow run from stacking: the next tick logs
  `skipped: the previous run is still active` and exits 0.

### Verify

```sh
crontab -l
journalctl -t alaminn-cron --since "1 hour ago"
/home/alamin/alaminn/cron/run-cron.sh session-cleanup 120   # run one job now
```

A `503 CRON_SECRET not configured` means the environment file has no
`CRON_SECRET`; the application fails closed without it.

## Scheduled database backup

Off by default. The crontab ships the line commented out:

```cron
# 17 2 * * *  ALAMINN_BACKUP_APPROVED=1 $ALAMINN_APP_DIR/cron/backup.sh
```

Uncomment it only after the owner has approved the target directory, the
off-host copy and the retention policy (`docs/PHASE-5-DATABASE.md`). The
crontab line is the record of that approval; the script refuses to run
without `ALAMINN_BACKUP_APPROVED=1`.

What `deploy/cron/backup.sh` does:

1. Refuses a backup directory inside a release directory, `releases/`,
   `staging/` or a repository checkout, and any directory writable by group
   or others.
2. Runs `release-backup.mjs <prefix> --approved` with the environment file
   loaded by Node (`--env-file`), never sourced. SQLite uses the online
   backup API and is integrity-checked; MariaDB is dumped and restored into
   the separate `alaminn_backup_verify_*` scratch database and compared
   before the artifact is published.
   The environment file is the only source of the backup target: Node lets an
   inherited variable win over `--env-file`, so the script reads
   `DATABASE_URL`, `NODE_ENV` and `BACKUP_VERIFY_DATABASE_URL` from the file
   with those names removed from the inherited environment, refuses to run
   when the file has no `DATABASE_URL`, and re-applies the file's values for
   the run. An exported `DATABASE_URL` can therefore no longer redirect the
   backup to another database.
3. Writes `$ALAMINN_BACKUP_DIR/.last-success.json` (mode 600): completion
   time, artifact path, size, SHA-256 and provider. The artifact is published
   as `alaminn-info-backup-<UTC timestamp>.sqlite` or `.sql.gz`.
4. Applies retention only when `BACKUP_RETENTION_COUNT` is a positive
   integer. It then deletes scheduled archives that are beyond both the keep
   count and `BACKUP_RETENTION_MAX_AGE_DAYS` (default 30), never the newest
   one, and never `pre-deploy-*` archives. Otherwise nothing is deleted and
   the directory grows until the owner decides.

Requirements: Node.js 22.13 or newer on the host (the online backup API),
and for MariaDB the `mariadb` / `mariadb-dump` clients plus
`BACKUP_VERIFY_DATABASE_URL`.

The scheduled backup runs on the host. It does not copy anything off the
host; a backup on the same disk is not a backup. Arrange the off-host copy
under the approved retention policy.

### Monitoring

Set `BACKUP_STATUS_FILE` in the application environment to the status file
path, and optionally `BACKUP_MAX_AGE_HOURS` (default 30, maximum 720). Then
`GET /api/cron/backup`, scheduled every 6 hours, answers:

| State | HTTP | Meaning |
| --- | --- | --- |
| `fresh` | 200 | The last verified backup is within the age limit and the artifact still matches the recorded size. |
| `unconfigured` | 200 | No status file configured; backups are operator-driven only. |
| `missing` | 503 | Scheduled backups are configured but have never succeeded. |
| `stale` | 503 | The last verified backup is older than `BACKUP_MAX_AGE_HOURS`. |
| `artifact_missing` | 503 | The recorded artifact was deleted or cannot be reached. |
| `artifact_changed` | 503 | The artifact no longer matches the recorded size. |
| `invalid` | 503 | The status file is unreadable, malformed or dated in the future. |

A 503 makes `run-cron.sh` exit non-zero, which is the alert. The endpoint
performs no backup and never touches the database.

## Changing the schedule

Edit `deploy/cron/alaminn.crontab` and reinstall it with `crontab`. Keep one
line per job and the `run-cron.sh <job> [timeout]` form: the schedule test
parses exactly that. A new cron route must be added there or listed under
"Not scheduled" with a reason, or CI fails.
