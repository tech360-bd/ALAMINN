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

  it("steps the eight expertise modules through one deck, not a flat grid", () => {
    const source = published(readFileSync(EXPERTISE, "utf8"));
    // The cards are a scroll-snapped deck now: one card forward at a time,
    // read in place, instead of eight boxes competing side by side.
    expect(source).toContain("<StackDeck");
    expect(source).toContain("EXPERTISE_MODULES.map");
    expect(source).toContain("label=\"Expertise modules\"");
    // Each module still opens its detail modal.
    expect(source).toMatch(/onOpen: \(\) => setActive\(m\)/);
  });

  it("keeps the deck readable without JavaScript", () => {
    const deck = readFileSync("src/components/site/stack-deck.tsx", "utf8");
    const css = readFileSync("src/app/globals.css", "utf8");
    // The cards are ordinary DOM in reading order, inside a real scroll
    // container — no absolutey-positioned stack and no JS-driven scrolling.
    expect(deck).toContain('className="sd__deck"');
    expect(deck).not.toMatch(/position:\s*absolute/);
    expect(css).toContain("scroll-snap-type: y mandatory");
    // Reduced motion turns the animation off, not the content.
    expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,400}scroll-snap-type: none/);
  });

  it("gives the card heading its own accent colour", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const title = css.match(/\.sd__title \{([\s\S]*?)\}/);
    expect(title, ".sd__title rule").toBeTruthy();
    expect(title![1]).toContain("background-image: var(--grad-intelligence)");
    expect(title![1]).toContain("background-clip: text");
  });
});
