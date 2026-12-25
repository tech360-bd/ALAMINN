#!/usr/bin/env node
/**
 * CI MariaDB runtime smoke (used only by .github/workflows/ci.yml).
 * ----------------------------------------------------------------------------
 * Modes:
 *   ensure-shadow  Create the empty shadow database used by
 *                  `prisma migrate diff --from-migrations` drift checks.
 *   persistence    Prove the replayed schema is live: open a Prisma client via
 *                  the MariaDB driver adapter, run a raw SELECT, and verify
 *                  that the migrated tables exist. Read-only — no rows are
 *                  written, so this never touches user data (there is none:
 *                  the job runs against a disposable per-run database).
 *
 * Requires DATABASE_URL (mysql://...) and DATABASE_PROVIDER=mysql; refuses to
 * run against non-loopback hosts so the script cannot be repurposed against a
 * shared server.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

const url = process.env.DATABASE_URL ?? "";
const provider = (process.env.DATABASE_PROVIDER ?? "").trim().toLowerCase();

function fail(message) {
  console.error(`[ci-mysql-smoke] ${message}`);
  process.exit(1);
}

if (provider !== "mysql") fail(`DATABASE_PROVIDER must be "mysql" (got "${provider || "(unset)"}")`);
let parsed;
try {
  parsed = new URL(url);
} catch {
  fail("DATABASE_URL is not a valid mysql:// URL");
}
if (!/^mysqls?:$/.test(parsed.protocol)) fail("DATABASE_URL must use the mysql:// scheme");
if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsed.hostname)) {
  fail(`Refusing to run against non-loopback host "${parsed.hostname}"`);
}
if (parsed.search || parsed.hash) fail("DATABASE_URL must not carry query/hash options");

const mode = process.argv[2];
if (!["ensure-shadow", "persistence"].includes(mode)) {
  fail("Usage: node scripts/ci-mysql-smoke.mjs <ensure-shadow|persistence>");
}

const adapter = new PrismaMariaDb({
  host: parsed.hostname.replace(/^\[|\]$/g, ""),
  port: parsed.port ? Number(parsed.port) : 3306,
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
  connectionLimit: 2,
  minimumIdle: 0,
  connectTimeout: 3_000,
  acquireTimeout: 10_000,
  socketTimeout: 20_000,
  queryTimeout: 15_000,
  charset: "utf8mb4",
});
const db = new PrismaClient({ adapter });

async function ensureShadow() {
  const shadowName = process.argv[3];
  if (!shadowName || !/^[a-z0-9_]+$/i.test(shadowName)) {
    fail("Shadow database name is missing or invalid");
  }
  await db.$executeRawUnsafe(
    `CREATE DATABASE IF NOT EXISTS \`${shadowName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  console.log(`[ci-mysql-smoke] shadow database "${shadowName}" ready`);
}

async function persistence() {
  const ok = await db.$queryRawUnsafe("SELECT 1 AS ok, DATABASE() AS db, VERSION() AS version");
  const row = Array.isArray(ok) ? ok[0] : ok;
  console.log(`[ci-mysql-smoke] connected: db=${row.db} version=${row.version}`);

  const tables = await db.$queryRawUnsafe(
    "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()",
  );
  const count = Number(Array.isArray(tables) ? tables[0].n : tables.n);
  if (!(count > 0)) fail("No tables found — migrations did not apply to the runtime database");
  console.log(`[ci-mysql-smoke] ${count} migrated tables present`);

  const required = ["User", "StaffAccount", "OutboundEmailJob", "Project"];
  for (const table of required) {
    const found = await db.$queryRawUnsafe(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?",
      table,
    );
    const n = Number(Array.isArray(found) ? found[0].n : found.n);
    if (n !== 1) fail(`Expected migrated table "${table}" is missing`);
  }
  console.log("[ci-mysql-smoke] required tables verified");
}

try {
  if (mode === "ensure-shadow") await ensureShadow();
  else await persistence();
  await db.$disconnect();
} catch (error) {
  console.error("[ci-mysql-smoke] FAILED:", error);
  process.exitCode = 1;
  await db.$disconnect().catch(() => {});
}
