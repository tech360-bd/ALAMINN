/**
 * mini-services/_shared/db-shim.ts
 * ------------------------------------------------------------------
 * Prisma 7 driver-adapter-compatible database helper for mini-services.
 *
 * Uses `createDriverAdapter` from `src/lib/prisma-adapter` so mini-services
 * boot cleanly against both SQLite (`@prisma/adapter-libsql`) and
 * MySQL/MariaDB (`@prisma/adapter-mariadb`) under Prisma 7 `engineType = "client"`.
 */

import { PrismaClient } from "@prisma/client";
import { loadEnvConfig } from "../../src/lib/load-env";
import { createDriverAdapter } from "../../src/lib/prisma-adapter";

loadEnvConfig();

export interface QueryResult {
  get<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<T[]>;
}

export interface DbHandle {
  query(sql: string): QueryResult;
  exec(sql: string): Promise<number>;
  close(): Promise<void>;
}

const clientsByUrl = new Map<string, PrismaClient>();

export function getPrisma(rawUrl?: string): PrismaClient {
  const cacheKey = rawUrl?.trim() || "__default__";
  const existing = clientsByUrl.get(cacheKey);
  if (existing) return existing;

  const adapter = createDriverAdapter(rawUrl);
  const client = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
  clientsByUrl.set(cacheKey, client);
  return client;
}

export async function closeAllPrismaClients(): Promise<void> {
  const entries = Array.from(clientsByUrl.values());
  clientsByUrl.clear();
  await Promise.all(entries.map((c) => c.$disconnect().catch(() => undefined)));
}

/**
 * Open a Prisma-7-backed database handle with async `get()`, `all()`, and `exec()`.
 */
export function openDatabase(rawUrl?: string, _opts?: { readonly?: boolean }): DbHandle {
  const p = getPrisma(rawUrl);
  const cacheKey = rawUrl?.trim() || "__default__";

  return {
    query(sql: string): QueryResult {
      return {
        async get<T = unknown>(): Promise<T | null> {
          const rows = await p.$queryRawUnsafe<T[]>(sql);
          return Array.isArray(rows) && rows.length > 0 ? (rows[0] as T) : null;
        },
        async all<T = unknown>(): Promise<T[]> {
          const rows = await p.$queryRawUnsafe<T[]>(sql);
          return Array.isArray(rows) ? (rows as T[]) : [];
        },
      };
    },
    async exec(sql: string): Promise<number> {
      try {
        return await p.$executeRawUnsafe(sql);
      } catch {
        return 0;
      }
    },
    async close(): Promise<void> {
      const instance = clientsByUrl.get(cacheKey);
      if (instance) {
        clientsByUrl.delete(cacheKey);
        await instance.$disconnect();
      }
    },
  };
}

export { getPrisma as prisma };
