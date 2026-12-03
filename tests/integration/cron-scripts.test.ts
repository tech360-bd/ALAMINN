import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { readBackupFreshness } from "@/lib/backup-status";

/**
 * The deployable cron scripts, executed for real against a loopback stub and
 * a disposable SQLite database. This is the contract between
 * deploy/cron/*.sh, the status file and GET /api/cron/backup.
 */
const REPO_ROOT = process.cwd();
const RUNNER = join(REPO_ROOT, "deploy/cron/run-cron.sh");
const BACKUP = join(REPO_ROOT, "deploy/cron/backup.sh");
const SECRET = "cron-script-secret-0123456789_-~+/=abcdef";
const HOUR = 3_600_000;

const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
const nodeSupportsOnlineBackup = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 13);
const haveTools = ["bash", "curl", "flock", "sha256sum", "stat"].every(
  (command) => spawnSync("sh", ["-c", `command -v ${command}`]).status === 0,
);
const describeScripts = haveTools && nodeSupportsOnlineBackup ? describe : describe.skip;

type Run = { status: number | null; stdout: string; stderr: string };

function run(command: string, args: string[], env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve) => {
    const childEnv = { ...process.env, ...env };
    delete childEnv.NODE_OPTIONS;
    const child = spawn(command, args, { cwd: REPO_ROOT, env: childEnv });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

describeScripts("deploy/cron/run-cron.sh", () => {
  let server: Server;
  let port = 0;
  let nextStatus = 200;
  let nextBody = '{"success":true,"data":{"ok":true}}';
  const received: Array<{ url: string; secret: string | undefined }> = [];
  let root: string;
  let envFile: string;
  let lockDir: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      received.push({ url: req.url ?? "", secret: req.headers["x-cron-secret"] as string | undefined });
      res.writeHead(nextStatus, { "content-type": "application/json" });
      res.end(nextBody);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    received.length = 0;
    nextStatus = 200;
    nextBody = '{"success":true,"data":{"ok":true}}';
    root = mkdtempSync(join(tmpdir(), "alaminn-cron-runner-"));
    envFile = join(root, "env");
    lockDir = join(root, "locks");
    writeFileSync(envFile, `CRON_SECRET="${SECRET}"\n`);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const runnerEnv = (overrides: Record<string, string> = {}) => ({
    ALAMINN_ENV_FILE: envFile,
    ALAMINN_CRON_BASE_URL: `http://127.0.0.1:${port}`,
    ALAMINN_CRON_LOCK_DIR: lockDir,
    ALAMINN_CRON_VERBOSE: "1",
    ...overrides,
  });

  it("sends the secret as a header to the loopback route and exits 0", async () => {
    const result = await run("bash", [RUNNER, "smoke-job", "10"], runnerEnv());

    expect(result.status).toBe(0);
    expect(received).toEqual([{ url: "/api/cron/smoke-job", secret: SECRET }]);
    expect(result.stderr).toContain("ok http=200");
    expect(result.stdout + result.stderr).not.toContain(SECRET);
  }, 30_000);

  it("exits non-zero and shows the response body when the application refuses the request", async () => {
    nextStatus = 401;
    nextBody = '{"success":false,"message":"Unauthorized"}';

    const result = await run("bash", [RUNNER, "smoke-job", "10"], runnerEnv());

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FAILED http=401");
    expect(result.stderr).toContain("Unauthorized");
  }, 30_000);

  it("exits non-zero when the application is unreachable", async () => {
    const result = await run(
      "bash",
      [RUNNER, "smoke-job", "5"],
      runnerEnv({ ALAMINN_CRON_BASE_URL: "http://127.0.0.1:1" }),
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FAILED curl_exit=");
    expect(received).toEqual([]);
  }, 30_000);

  it("refuses a non-loopback origin", async () => {
    const result = await run(
      "bash",
      [RUNNER, "smoke-job", "10"],
      runnerEnv({ ALAMINN_CRON_BASE_URL: "https://alaminn.info" }),
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("must be a loopback address");
    expect(received).toEqual([]);
  }, 30_000);

  it.each([
    ["absent", "DATABASE_URL=file:/tmp/unused.db\n"],
    ["too short", 'CRON_SECRET="short"\n'],
    ["quoted wrongly", 'CRON_SECRET="has a space in it and is long enough"\n'],
  ])("refuses to run with a CRON_SECRET that is %s", async (_label, contents) => {
    writeFileSync(envFile, contents);

    const result = await run("bash", [RUNNER, "smoke-job", "10"], runnerEnv());

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("CRON_SECRET is missing, too short or has an unsupported format");
    expect(received).toEqual([]);
  }, 30_000);

  it("skips a tick while the previous run still holds the lock", async () => {
    mkdirSync(lockDir, { recursive: true });
    const lock = join(lockDir, "smoke-job.lock");
    const ready = join(root, "ready");
    const holder = spawn("flock", [lock, "-c", `echo ready > ${ready}; sleep 10`], { stdio: "ignore" });

    try {
      for (let i = 0; i < 100 && !existsSync(ready); i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(existsSync(ready)).toBe(true);

      const result = await run("bash", [RUNNER, "smoke-job", "10"], runnerEnv());

      expect(result.status).toBe(0);
      expect(result.stderr).toContain("skipped: the previous run is still active");
      expect(received).toEqual([]);
    } finally {
      holder.kill("SIGKILL");
    }
  }, 30_000);

  it("rejects an out-of-range timeout and an invalid job name", async () => {
    const timeout = await run("bash", [RUNNER, "smoke-job", "2"], runnerEnv());
    expect(timeout.status).toBe(1);
    expect(timeout.stderr).toContain("timeout must be an integer");

    const name = await run("bash", [RUNNER, "../etc/passwd", "10"], runnerEnv());
    expect(name.status).toBe(2);
    expect(received).toEqual([]);
  }, 30_000);
});

describeScripts("deploy/cron/backup.sh", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function makeApp(envExtra = ""): { root: string; app: string; envFile: string; dbPath: string; backups: string } {
    const root = mkdtempSync(join(tmpdir(), "alaminn-cron-backup-"));
    roots.push(root);
    const app = join(root, "app");
    mkdirSync(join(app, "shared"), { recursive: true });
    mkdirSync(join(app, "current"));
    for (const name of ["release-backup.mjs", "database-catalog.mjs", "backup-retention.mjs"]) {
      symlinkSync(join(REPO_ROOT, "scripts", name), join(app, "current", name));
    }
    const dbPath = join(root, "db", "custom.db");
    mkdirSync(join(root, "db"));
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT)');
    db.prepare('INSERT INTO "User" (id, email) VALUES (?, ?)').run("u1", "a@example.invalid");
    db.close();

    const envFile = join(app, "shared", ".env");
    writeFileSync(envFile, `NODE_ENV=production\nDATABASE_URL="file:${dbPath}"\n${envExtra}`);
    chmodSync(envFile, 0o600);
    return { root, app, envFile, dbPath, backups: join(app, "backups") };
  }

  const runBackup = (app: string, extra: Record<string, string> = {}) =>
    run("bash", [BACKUP], {
      ALAMINN_APP_DIR: app,
      ALAMINN_NODE_BIN: process.execPath,
      ALAMINN_CRON_VERBOSE: "1",
      ...extra,
    });

  const archives = (backups: string) =>
    readdirSync(backups).filter((name) => name.startsWith("alaminn-info-backup-")).sort();

  const tableNames = (path: string) => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>)
        .map((row) => row.name);
    } finally {
      db.close();
    }
  };

  const makeDecoy = (root: string) => {
    const path = join(root, "db", "decoy.db");
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE "Decoy" (id TEXT PRIMARY KEY)');
    db.close();
    return path;
  };

  const seedOldArchives = (backups: string) => {
    mkdirSync(backups, { recursive: true });
    chmodSync(backups, 0o700);
    const old = new Date("2020-01-01T00:00:00Z");
    for (const name of [
      "alaminn-info-backup-20200101T000000Z.sqlite",
      "alaminn-info-backup-20200102T000000Z.sql.gz",
      "pre-deploy-abc123.sqlite",
    ]) {
      const path = join(backups, name);
      writeFileSync(path, "old");
      utimesSync(path, old, old);
    }
  };

  it("refuses to run without the recorded approval", async () => {
    const { app, backups } = makeApp();

    const result = await runBackup(app);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("ALAMINN_BACKUP_APPROVED");
    expect(existsSync(backups)).toBe(false);
  }, 30_000);

  it("publishes a verified artifact and a status file the application can read", async () => {
    const { app, dbPath, backups } = makeApp();
    const before = sha256(dbPath);

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Database backup created and independently reopened or restored.");

    const published = archives(backups);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatch(/^alaminn-info-backup-\d{8}T\d{6}Z\.sqlite$/);
    const artifact = join(backups, published[0]);
    // The artifact is the configured database, not whatever the caller exported.
    expect(tableNames(artifact)).toContain("User");

    const freshness = readBackupFreshness({
      statusFile: join(backups, ".last-success.json"),
      maxAgeMs: 30 * HOUR,
      now: new Date(),
    });
    expect(freshness).toMatchObject({
      state: "fresh",
      record: {
        artifact,
        bytes: statSync(artifact).size,
        sha256: sha256(artifact),
        provider: "sqlite",
      },
    });

    expect(statSync(backups).mode & 0o777).toBe(0o700);
    expect(statSync(join(backups, ".last-success.json")).mode & 0o777).toBe(0o600);
    expect(statSync(artifact).mode & 0o777).toBe(0o600);
    // The live database is only read.
    expect(sha256(dbPath)).toBe(before);
  }, 30_000);

  it("refuses a release directory as backup storage", async () => {
    const { app } = makeApp();

    const result = await runBackup(app, {
      ALAMINN_BACKUP_APPROVED: "1",
      ALAMINN_BACKUP_DIR: join(app, "current", "backups"),
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("is not backup storage");
    expect(existsSync(join(app, "current", "backups"))).toBe(false);
  }, 30_000);

  it("refuses a backup directory writable by group or others", async () => {
    const { app, backups } = makeApp();
    mkdirSync(backups, { recursive: true });
    chmodSync(backups, 0o770);

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("must not be writable by group or others");
    expect(archives(backups)).toEqual([]);
  }, 30_000);

  it("fails without writing a status file when the source database is missing", async () => {
    const { root, app, envFile } = makeApp();
    writeFileSync(envFile, `NODE_ENV=production\nDATABASE_URL="file:${join(root, "missing.db")}"\n`);
    // An exported DATABASE_URL must not become the backup target instead.
    const decoy = makeDecoy(root);

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1", DATABASE_URL: `file:${decoy}` });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("release-backup.mjs failed");
    expect(result.stderr).toContain("Database backup failed during source validation");
    expect(result.stderr).toContain("missing.db");
    expect(
      readBackupFreshness({
        statusFile: join(app, "backups", ".last-success.json"),
        maxAgeMs: 30 * HOUR,
        now: new Date(),
      }),
    ).toEqual({ state: "missing" });
  }, 30_000);

  it("backs up the database named by the environment file, not an inherited DATABASE_URL", async () => {
    const { root, app, backups } = makeApp();
    const decoy = makeDecoy(root);

    const result = await runBackup(app, {
      ALAMINN_BACKUP_APPROVED: "1",
      DATABASE_URL: `file:${decoy}`,
      NODE_ENV: "development",
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("ignoring the inherited DATABASE_URL");
    const published = archives(backups);
    expect(published).toHaveLength(1);
    const tables = tableNames(join(backups, published[0]));
    expect(tables).toContain("User");
    expect(tables).not.toContain("Decoy");
  }, 30_000);

  it("refuses to run when the environment file does not define DATABASE_URL", async () => {
    const { app, envFile, dbPath, backups } = makeApp();
    writeFileSync(envFile, "NODE_ENV=production\n");

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1", DATABASE_URL: `file:${dbPath}` });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not define DATABASE_URL");
    expect(existsSync(backups) ? archives(backups) : []).toEqual([]);
  }, 30_000);

  it("never replaces an existing artifact when two runs share a second", async () => {
    const { app, backups } = makeApp();

    const first = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });
    const second = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });

    expect(first.status).toBe(0);
    expect(second.status).toBe(0);
    expect(archives(backups)).toHaveLength(2);
  }, 60_000);

  it("deletes nothing unless retention is enabled", async () => {
    const { app, backups } = makeApp();
    seedOldArchives(backups);

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("retention disabled");
    expect(archives(backups)).toHaveLength(3);
    expect(existsSync(join(backups, "pre-deploy-abc123.sqlite"))).toBe(true);
  }, 30_000);

  it("applies the opt-in retention to scheduled archives only", async () => {
    const { app, backups } = makeApp('BACKUP_RETENTION_COUNT="1"\nBACKUP_RETENTION_MAX_AGE_DAYS="1"\n');
    seedOldArchives(backups);

    const result = await runBackup(app, { ALAMINN_BACKUP_APPROVED: "1" });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("retention applied keep=1");
    const remaining = archives(backups);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).not.toContain("20200101");
    expect(remaining[0]).not.toContain("20200102");
    expect(existsSync(join(backups, "pre-deploy-abc123.sqlite"))).toBe(true);
  }, 30_000);
});
