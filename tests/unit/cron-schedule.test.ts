import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The cron schedule is the contract between `src/app/api/cron/*` and the
 * host. These checks keep `deploy/cron/alaminn.crontab` complete and keep
 * the runner from ever putting the cron secret in a URL or in argv.
 */
const REPO_ROOT = process.cwd();
const CRONTAB = readFileSync(join(REPO_ROOT, "deploy/cron/alaminn.crontab"), "utf8");
const RUNNER = readFileSync(join(REPO_ROOT, "deploy/cron/run-cron.sh"), "utf8");
const BACKUP = readFileSync(join(REPO_ROOT, "deploy/cron/backup.sh"), "utf8");
const DEPLOY_WORKFLOW = readFileSync(join(REPO_ROOT, ".github/workflows/deploy.yml"), "utf8");

const CRON_ROUTES = readdirSync(join(REPO_ROOT, "src/app/api/cron"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

/** Routes with no schedule; each must be justified in the crontab itself. */
const NOT_SCHEDULED = ["notification-queue", "referral-retry", "sitemap-generate"];

const JOB_LINE =
  /^([0-9*/,-]+) +([0-9*/,-]+) +([0-9*/,-]+) +([0-9*/,-]+) +([0-9*/,-]+) +\$(?:\{ALAMINN_APP_DIR\}|ALAMINN_APP_DIR)\/cron\/run-cron\.sh +([a-z0-9-]+)(?: +([0-9]+))? *$/;

const activeLines = CRONTAB.split("\n")
  .map((line) => line.trim())
  .filter((line) => line !== "" && !line.startsWith("#"));

const jobs = activeLines.flatMap((line) => {
  const match = JOB_LINE.exec(line);
  return match
    ? [{ schedule: match.slice(1, 6), name: match[6], timeout: match[7] === undefined ? 55 : Number(match[7]) }]
    : [];
});

const FIELD_RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function isValidCronField(field: string, min: number, max: number): boolean {
  return field.split(",").every((part) => {
    const [range, step, ...rest] = part.split("/");
    if (rest.length > 0) return false;
    if (step !== undefined && !/^[1-9][0-9]*$/.test(step)) return false;
    if (range === "*") return true;
    const bounds = range.split("-");
    if (bounds.length > 2) return false;
    if (!bounds.every((bound) => /^[0-9]+$/.test(bound) && Number(bound) >= min && Number(bound) <= max)) return false;
    return bounds.length === 1 || Number(bounds[0]) <= Number(bounds[1]);
  });
}

describe("cron schedule", () => {
  it("schedules every cron route that does work, exactly once", () => {
    const names = jobs.map((job) => job.name);
    expect([...new Set(names)].sort()).toEqual(names.sort());
    expect(names.sort()).toEqual(CRON_ROUTES.filter((route) => !NOT_SCHEDULED.includes(route)));
  });

  it("gives every job a valid five-field cron expression and a bounded timeout", () => {
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) {
      job.schedule.forEach((field, index) => {
        const [min, max] = FIELD_RANGES[index];
        expect(isValidCronField(field, min, max), `${job.name} field ${index + 1}: ${field}`).toBe(true);
      });
      expect(Number.isInteger(job.timeout) && job.timeout >= 5 && job.timeout <= 3600, job.name).toBe(true);
    }
  });

  it("documents why the unscheduled routes are not scheduled", () => {
    const comments = CRONTAB.split("\n").filter((line) => line.trim().startsWith("#"));
    for (const route of NOT_SCHEDULED) {
      expect(jobs.some((job) => job.name === route), route).toBe(false);
      expect(comments.some((line) => line.includes(route) && /—/.test(line)), route).toBe(true);
    }
  });

  it("configures the host paths and silences success mail", () => {
    expect(CRONTAB).toMatch(/^ALAMINN_APP_DIR=\/.*$/m);
    expect(CRONTAB).toMatch(/^ALAMINN_ENV_FILE=\/.*\.env$/m);
    expect(CRONTAB).toMatch(/^ALAMINN_CRON_BASE_URL=http:\/\/127\.0\.0\.1:[0-9]+$/m);
    expect(CRONTAB).toMatch(/^MAILTO=""$/m);
  });

  it("contains no secret and no query-string secret", () => {
    expect(CRONTAB).not.toMatch(/\?secret|secret=/i);
    expect(CRONTAB).not.toMatch(/\b[0-9a-f]{32,}\b/i);
  });

  it("ships the database backup job commented out", () => {
    expect(activeLines.filter((line) => line.includes("backup.sh"))).toEqual([]);
    expect(CRONTAB).toMatch(/^# *[0-9*/,-]+ +[0-9*/,-]+ +[0-9*/,-]+ +[0-9*/,-]+ +[0-9*/,-]+ +ALAMINN_BACKUP_APPROVED=1 /m);
  });

  it("keeps the cron scripts executable", () => {
    for (const script of ["run-cron.sh", "backup.sh"]) {
      expect(statSync(join(REPO_ROOT, "deploy/cron", script)).mode & 0o111, script).not.toBe(0);
    }
  });
});

describe("cron runner", () => {
  // Join continuation lines and trailing pipes so one logical command is one line.
  const normalized = RUNNER.replace(/\\\n\s*/g, " ").replace(/\|\s*\n\s*/g, "| ");

  it("hands the secret to curl in a config on stdin, never as an argument", () => {
    expect(normalized).toMatch(/printf 'header = "x-cron-secret: %s[^']*' "\$SECRET"[^|]*\| *curl --config -/);
    expect(RUNNER).not.toMatch(/curl[^\n]*(--header|-H )/);
  });

  it("reads the environment file as data instead of sourcing it", () => {
    for (const script of [RUNNER, BACKUP]) {
      expect(script).not.toMatch(/(^|[\s;])(source|\.)\s+"?\$ENV_FILE/);
      expect(script).toMatch(/sed -n/);
    }
    expect(BACKUP).toMatch(/--env-file="\$ENV_FILE"/);
  });

  it("targets loopback unless a remote origin is explicitly allowed", () => {
    expect(RUNNER).toContain("127\\.0\\.0\\.1|localhost");
    expect(RUNNER).toMatch(/ALAMINN_CRON_ALLOW_REMOTE/);
  });

  it("takes a per-job lock and validates its arguments", () => {
    expect(RUNNER).toMatch(/flock -n/);
    expect(RUNNER).toMatch(/\^\[a-z0-9\]\[a-z0-9-\]\{0,63\}\$/);
    expect(RUNNER).toMatch(/TIMEOUT > 3600/);
  });
});

describe("scheduled backup wrapper", () => {
  it("requires an explicit approval and a private target", () => {
    expect(BACKUP).toMatch(/ALAMINN_BACKUP_APPROVED/);
    expect(BACKUP).toMatch(/--approved/);
    expect(BACKUP).toMatch(/umask 077/);
    expect(BACKUP).toMatch(/is not backup storage/);
    expect(BACKUP).toMatch(/must not be writable by group or others/);
  });

  it("deletes nothing unless retention is a positive integer", () => {
    expect(BACKUP).toMatch(/\[\[ "\$KEEP" =~ \^\[1-9\]\[0-9\]\{0,4\}\$ \]\]/);
    expect(BACKUP).toMatch(/BACKUP_RETENTION_MAX_AGE_DAYS/);
  });

  it("records a status file the application can read", () => {
    expect(BACKUP).toMatch(/\.last-success\.json/);
    expect(BACKUP).toMatch(/completedAt, artifact, bytes, sha256, provider/);
  });

  it("finds its scripts in the release the deploy workflow ships", () => {
    expect(DEPLOY_WORKFLOW).toContain("scripts/release-backup.mjs scripts/backup-retention.mjs scripts/database-catalog.mjs .next/standalone/");
    expect(DEPLOY_WORKFLOW).toContain("release-backup.mjs backup-retention.mjs database-catalog.mjs; do");
  });
});

describe("cron route documentation", () => {
  it("does not advertise the query-string secret that cron-auth rejects", () => {
    for (const route of CRON_ROUTES) {
      const source = readFileSync(join(REPO_ROOT, "src/app/api/cron", route, "route.ts"), "utf8");
      expect(source, route).not.toMatch(/\(or `\?secret=`/);
    }
  });
});
