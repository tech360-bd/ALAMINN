import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Wording that must not be published on the homepage. Each entry names the
 * place it was removed from; docs/CLAIM_REGISTER.md holds the governance row
 * (rejected, or awaiting the owner's approval).
 */
const BANNED: { pattern: RegExp; where: string }[] = [
  { pattern: /trusted executive platform/i, where: "hero" },
  { pattern: /\b8 nodes\b/i, where: "hero" },
  { pattern: /signals?\s*active/i, where: "hero" },
  { pattern: /ai[ -]governed/i, where: "hero and footer" },
  { pattern: /verified profile/i, where: "identity strip" },
  { pattern: /·\s*verified\b/i, where: "identity strip" },
  { pattern: /verified hub/i, where: "footer" },
  { pattern: /primary verified account/i, where: "footer" },
];

/**
 * The homepage files that have been through the redesign. Each block adds
 * its sections here, so the wording is checked wherever it has been reviewed.
 */
const FILES = [
  "src/components/site/sections/hero.tsx",
  "src/components/site/sections/contact-profile-social.tsx",
  "src/components/site/footer.tsx",
];

/** Block and line comments, including JSX comments, are not published text. */
function published(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

describe("published claims", () => {
  it.each(BANNED)("does not publish the $where wording", ({ pattern }) => {
    for (const file of FILES) {
      expect(pattern.test(published(readFileSync(file, "utf8"))), file).toBe(false);
    }
  });
});
