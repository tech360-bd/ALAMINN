import fs from "node:fs";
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
  return /^mysql:\/\//i.test(raw);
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

function resolveMysqlSsl(): { ca?: string; rejectUnauthorized: boolean } | undefined {
  const mode = process.env.DATABASE_SSL?.trim().toLowerCase();
  const caPath = process.env.MYSQL_SSL_CA?.trim();
  if (!caPath && mode !== "true" && mode !== "required" && mode !== "1") return undefined;
  const ssl: { ca?: string; rejectUnauthorized: boolean } = { rejectUnauthorized: true };
  if (caPath) {
    ssl.ca = fs.readFileSync(caPath, "utf8");
  }
  return ssl;
}

/** Build the driver adapter matching the given (or ambient) DATABASE_URL. */
export function createDriverAdapter(rawUrl?: string): DriverAdapter {
  const raw = resolveDatabaseUrl(rawUrl);
  if (isMysqlUrl(raw)) {
    const u = new URL(raw);
    const ssl = resolveMysqlSsl();
    return new PrismaMariaDb({
      host: u.hostname.replace(/^\[|\]$/g, ""),
      port: u.port ? Number(u.port) : 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password || ""),
      database: decodeURIComponent(u.pathname.replace(/^\//, "")),
      connectionLimit: resolvePoolLimit(),
      minimumIdle: 0,
      connectTimeout: 3_000,
      acquireTimeout: resolveAcquireTimeoutMs(),
      socketTimeout: 20_000,
      queryTimeout: 15_000,
      ...(ssl ? { ssl } : {}),
    });
  }
  return new PrismaLibSql({ url: raw });
}
