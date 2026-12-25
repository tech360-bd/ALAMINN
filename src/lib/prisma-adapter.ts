import fs from "node:fs";
import path from "node:path";
import { resolveDatabaseUrl } from "./database-url";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

/**
 * Dual-mode Prisma driver adapter factory.
 *
 * The schema is generated with `engineType = "client"`, which means every
 * PrismaClient must be constructed with a driver adapter. Which adapter is
 * required depends on the DATABASE_URL scheme:
 *
 *   - mysql://  → @prisma/adapter-mariadb (production: MariaDB / MySQL)
 *   - file:, libsql:, http(s):// → @prisma/adapter-libsql (development: SQLite)
 */
export type DriverAdapter = PrismaLibSql | PrismaMariaDb;

export function isMysqlUrl(raw: string): boolean {
  return /^mysqls?:\/\//i.test(raw);
}

/**
 * Resolve a bounded MariaDB connection pool limit from DATABASE_POOL_LIMIT.
 * Defaults to 10 (avoiding starvation on parallel admin dashboard queries
 * while staying safe for shared MariaDB servers) and clamps to [1, 100].
 */
export function resolvePoolLimit(rawLimit = process.env.DATABASE_POOL_LIMIT): number {
  if (!rawLimit || !rawLimit.trim()) return 10;
  const parsed = Number.parseInt(rawLimit.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.min(parsed, 100);
}

export function resolveAcquireTimeoutMs(
  rawTimeout = process.env.DATABASE_ACQUIRE_TIMEOUT_MS,
): number {
  if (!rawTimeout || !rawTimeout.trim()) return 10_000;
  const parsed = Number.parseInt(rawTimeout.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1_000) return 10_000;
  return Math.min(parsed, 60_000);
}

function resolveMysqlSsl(
  url?: URL,
): { ca?: string; rejectUnauthorized: boolean } | undefined {
  const mode = process.env.DATABASE_SSL?.trim().toLowerCase();
  const caPath =
    process.env.MYSQL_SSL_CA?.trim() ||
    url?.searchParams.get("sslca")?.trim() ||
    url?.searchParams.get("sslrootcert")?.trim() ||
    "";
  const urlSsl = url?.searchParams.get("ssl")?.trim().toLowerCase();
  const urlSslMode = (
    url?.searchParams.get("sslmode") ||
    url?.searchParams.get("ssl-mode") ||
    ""
  )
    .trim()
    .toLowerCase();
  const schemeRequiresTls = url?.protocol.toLowerCase() === "mysqls:";
  const urlWantsTls =
    urlSsl === "true" ||
    urlSsl === "1" ||
    urlSslMode === "require" ||
    urlSslMode === "required" ||
    urlSslMode === "verify_ca" ||
    urlSslMode === "verify_identity" ||
    urlSslMode === "verify-full";

  if (!schemeRequiresTls && !caPath && !urlWantsTls && mode !== "true" && mode !== "required" && mode !== "1") {
    return undefined;
  }
  const ssl: { ca?: string; rejectUnauthorized: boolean } = { rejectUnauthorized: true };
  if (caPath) {
    ssl.ca = fs.readFileSync(/*turbopackIgnore: true*/ caPath, "utf8");
  }
  return ssl;
}

/**
 * Inspect the generated Prisma client's datasource provider (`sqlite` | `mysql`)
 * so we fail closed instead of silently running a SQLite-compiled client
 * against `mysql://` (or vice versa).
 */
export function detectGeneratedPrismaProvider(cwd = process.cwd()): "sqlite" | "mysql" | null {
  try {
    const schemaPath = path.join(cwd, "node_modules", ".prisma", "client", "schema.prisma");
    if (!fs.existsSync(schemaPath)) return null;
    const head = fs.readFileSync(schemaPath, "utf8").slice(0, 1024);
    const match = head.match(/datasource\s+db\s*\{[\s\S]*?provider\s*=\s*"(sqlite|mysql)"/);
    return match ? (match[1] as "sqlite" | "mysql") : null;
  } catch {
    return null;
  }
}

export function assertGeneratedClientMatchesUrl(rawUrl: string, cwd = process.cwd()): void {
  const expected: "sqlite" | "mysql" = isMysqlUrl(rawUrl) ? "mysql" : "sqlite";
  const generated = detectGeneratedPrismaProvider(cwd);
  if (generated && generated !== expected) {
    throw new Error(
      `Prisma client provider mismatch: generated client targets "${generated}" but DATABASE_URL requires "${expected}". ` +
        `Rebuild with DATABASE_PROVIDER=${expected} or run \`node scripts/prisma-generate.mjs generate ${expected}\`.`,
    );
  }
}

/** Build the driver adapter matching the given (or ambient) DATABASE_URL. */
export function createDriverAdapter(rawUrl?: string): DriverAdapter {
  const raw = resolveDatabaseUrl(rawUrl);
  assertGeneratedClientMatchesUrl(raw);
  if (isMysqlUrl(raw)) {
    const u = new URL(raw);
    const ssl = resolveMysqlSsl(u);
    const urlConnLimit = u.searchParams.get("connection_limit") ?? undefined;
    const urlPoolTimeoutSec = u.searchParams.get("pool_timeout");
    const urlConnectTimeoutSec = u.searchParams.get("connect_timeout");
    const urlSocketTimeoutSec = u.searchParams.get("socket_timeout");
    const socketPath = u.searchParams.get("socket") || u.searchParams.get("socketPath") || undefined;
    const charset = u.searchParams.get("charset") || "utf8mb4";
    const parseSecMs = (v: string | null, fallback: number, min: number, max: number) => {
      if (!v) return fallback;
      const n = Number.parseFloat(v);
      if (!Number.isFinite(n) || n <= 0) return fallback;
      return Math.min(max, Math.max(min, Math.round(n * 1000)));
    };
    return new PrismaMariaDb({
      host: u.hostname.replace(/^\[|\]$/g, ""),
      port: u.port ? Number(u.port) : 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password || ""),
      database: decodeURIComponent(u.pathname.replace(/^\//, "")),
      connectionLimit: resolvePoolLimit(process.env.DATABASE_POOL_LIMIT || urlConnLimit),
      minimumIdle: 0,
      connectTimeout: parseSecMs(urlConnectTimeoutSec, 3_000, 1_000, 30_000),
      acquireTimeout: process.env.DATABASE_ACQUIRE_TIMEOUT_MS
        ? resolveAcquireTimeoutMs()
        : parseSecMs(urlPoolTimeoutSec, 10_000, 1_000, 60_000),
      socketTimeout: parseSecMs(urlSocketTimeoutSec, 20_000, 1_000, 120_000),
      queryTimeout: 15_000,
      charset,
      ...(socketPath ? { socketPath } : {}),
      ...(ssl ? { ssl } : {}),
    });
  }
  return new PrismaLibSql({ url: raw });
}
