import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PRIMITIVES = "src/components/site/sections/section-primitives.tsx";
const EXPERTISE = "src/components/site/sections/expertise.tsx";

/** Block and line comments are not published text. */
function published(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

describe("section primitives", () => {
  it("render without a client-side animation library", () => {
    for (const file of [PRIMITIVES, EXPERTISE]) {
      const source = published(readFileSync(file, "utf8"));
      expect(source, file).not.toMatch(/framer-motion/);
      expect(source, file).not.toMatch(/\bwhileInView\b/);
      expect(source, file).not.toMatch(/\buseState\b[\s\S]*\bsetHovered\b/);
    }
  });

  it("reveal the heading with a CSS class that also runs without JavaScript", () => {
    const source = readFileSync(PRIMITIVES, "utf8");
    expect(source).toMatch(/className=\{cn\(\s*"rise-in max-w-3xl"/);
    expect(source).not.toMatch(/^["']use client["']/m);
  });

  it("give each expertise card a heading and a staggered reveal", () => {
    const source = published(readFileSync(EXPERTISE, "utf8"));
    expect(source).toMatch(/<h3 className="type-card-title/);
    expect(source).toMatch(/animationDelay: `\$\{i \* 60\}ms`/);
    expect(source).toContain("depth-grid");
  });
});
