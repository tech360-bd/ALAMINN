import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Dependency security regression guards (Phase C).
 *
 * 1. GHSA-f763-mv98-7rv9 / CVE-2026-139877 — mysql2 SQL injection under the
 *    server's NO_BACKSLASH_ESCAPES SQL mode (text-protocol `query()` path).
 *    Affected: <= 3.24.6. Patched: 3.25.0. mysql2 reaches this repository only
 *    through the `prisma` CLI package (runtime queries use the dedicated
 *    `@prisma/adapter-mariadb` driver), and the npm `override` pins every
 *    resolved copy to the patched minor line.
 *
 * 2. The domutils/htmlparser2/html-to-text ReDoS/stack-overflow advisory chain
 *    (GHSA-42h4-gpjh-8xhf and related) entered the production tree only via
 *    `react-email` + `@react-email/components`, which were unused (email
 *    templates are hand-rolled in `src/lib/email/`) and have been removed.
 *
 * These assertions fail the suite if a dependency change reintroduces either
 * exposure — they are regression guards, not audit-report substitutes.
 */

const ROOT = join(__dirname, "../..");
type Lockfile = {
  version: number;
  packages?: Record<string, { version?: string }>;
  dependencies?: Record<string, { version?: string }>;
};

const lockfile: Lockfile = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  overrides?: Record<string, string>;
};

function resolvedVersions(name: string): string[] {
  const versions = new Set<string>();
  const entry = lockfile.packages?.[`node_modules/${name}`];
  if (entry?.version) versions.add(entry.version);
  for (const [path, meta] of Object.entries(lockfile.packages ?? {})) {
    if (path.endsWith(`/node_modules/${name}`) && meta.version) versions.add(meta.version);
  }
  // Lockfile v1 fallback.
  if (lockfile.dependencies?.[name]?.version) versions.add(lockfile.dependencies[name].version);
  return [...versions];
}

function atLeast(version: string, minimum: [number, number, number]): boolean {
  const parts = version.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return false;
  const [major, minor, patch] = parts;
  const [minMajor, minMinor, minPatch] = minimum;
  return (
    major > minMajor ||
    (major === minMajor && minor > minMinor) ||
    (major === minMajor && minor === minMinor && patch >= minPatch)
  );
}

describe("dependency security regression guards", () => {
  it("keeps every resolved mysql2 copy at the GHSA-f763-mv98-7rv9 patched version (>= 3.25.0)", () => {
    const override = pkg.overrides?.mysql2;
    expect(override, "package.json overrides must pin mysql2 explicitly").toBeDefined();

    const versions = resolvedVersions("mysql2");
    expect(versions.length, "mysql2 must be present in the lockfile (prisma CLI)").toBeGreaterThan(0);
    for (const version of versions) {
      expect(
        atLeast(version, [3, 25, 0]),
        `mysql2 ${version} is inside the GHSA-f763-mv98-7rv9 vulnerable range (<= 3.24.6)`,
      ).toBe(true);
    }
  });

  it("keeps the unused react-email packages out of the production dependency tree", () => {
    for (const name of ["react-email", "@react-email/components"]) {
      expect(pkg.dependencies?.[name], `${name} must not be a direct dependency`).toBeUndefined();
      expect(pkg.devDependencies?.[name], `${name} must not be a dev dependency`).toBeUndefined();
      expect(
        lockfile.packages?.[`node_modules/${name}`],
        `${name} must not re-enter the lockfile`,
      ).toBeUndefined();
    }
    for (const name of ["@react-email/render", "html-to-text"]) {
      expect(
        lockfile.packages?.[`node_modules/${name}`],
        `${name} (react-email chain) must not re-enter the lockfile`,
      ).toBeUndefined();
    }
  });

  it("keeps the app on the MariaDB driver adapter rather than mysql2 for runtime queries", () => {
    expect(pkg.dependencies?.["@prisma/adapter-mariadb"]).toBeDefined();
  });
});
