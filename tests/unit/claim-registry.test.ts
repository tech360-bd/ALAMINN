import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLAIM_REGISTRY } from "@/lib/site-data";

/**
 * The public claim registry and the search palette both point visitors at
 * homepage anchors. Removing a section must not leave those pointers behind,
 * so every anchor they cite has to exist in the rendered site components and
 * every file named as evidence has to exist.
 */

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const siteFiles = sourceFiles("src/components/site");
const allSourceFiles = sourceFiles("src");
const siteIds = new Set(
  siteFiles.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/\bid="([\w-]+)"/g)].map((match) => match[1])),
);
const sourceBasenames = new Set(allSourceFiles.map((file) => file.split("/").pop()));

describe("public claim registry", () => {
  it("links every claim to an anchor the site renders", () => {
    const missing = CLAIM_REGISTRY
      .filter((claim) => claim.source.anchor.startsWith("#") && !siteIds.has(claim.source.anchor.slice(1)))
      .map((claim) => `${claim.id} → ${claim.source.anchor}`);
    expect(missing).toEqual([]);
  });

  it("cites only files that exist", () => {
    const missing: string[] = [];
    for (const claim of CLAIM_REGISTRY) {
      for (const token of claim.evidence.match(/[\w./-]+\.tsx?\b/g) ?? []) {
        const exists = token.includes("/") ? existsSync(token) : sourceBasenames.has(token);
        if (!exists) missing.push(`${claim.id} → ${token}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps claim ids unique and statuses within the documented set", () => {
    const ids = CLAIM_REGISTRY.map((claim) => claim.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const claim of CLAIM_REGISTRY) {
      expect(["verified", "pending", "contextual", "anecdotal"]).toContain(claim.status);
      expect(claim.dateVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe("search palette navigation", () => {
  it("points every in-page anchor at an element the site renders", () => {
    const palette = readFileSync("src/components/site/search-palette.tsx", "utf8");
    const anchors = [...palette.matchAll(/href: "#([\w-]+)"/g)].map((match) => match[1]);
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((anchor) => !siteIds.has(anchor))).toEqual([]);
  });
});
