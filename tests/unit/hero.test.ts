import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROFILE } from "@/lib/site-data";
import { renderedText } from "../support/jsx-text";

/**
 * Guards the content and the claim rules of the homepage hero (Block 1)
 * and of the flat operating-model section that replaced the hero's 3D
 * diagram.
 *
 * The hero is the one place where wording is hand-set around the accent
 * span, so the headline is compared with `PROFILE.headline` here instead
 * of being read from it. The claims the owner withdrew must not come back
 * in the hero, in its successor section or in the footer that ships with
 * the same page.
 */

const hero = readFileSync("src/components/site/sections/hero.tsx", "utf8");
const model = readFileSync(
  "src/components/site/sections/operating-model-section.tsx",
  "utf8",
);
const footer = readFileSync("src/components/site/footer.tsx", "utf8");
const chrome = readFileSync("src/components/site/site-chrome.tsx", "utf8");

/** Block and line comments, including JSX comments, are not published text. */
function published(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

const WITHDRAWN = [
  /trusted executive platform/i,
  /\b8 nodes\b/i,
  /nodes:\s*8/i,
  /signals?\s*active/i,
  /ai[ -]governed/i,
];

describe("hero content", () => {
  it("keeps the headline identical to PROFILE.headline", () => {
    const h1 = hero.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "";
    // Rendered text, as a browser reads it: JSX drops whitespace-only lines
    // between elements, so only explicit `{" "}` keeps two spans apart.
    expect(renderedText(h1)).toBe(PROFILE.headline);
  });

  it("keeps both actions and their anchors", () => {
    const contact =
      hero.match(/<Link\s+href="#contact"[\s\S]*?<\/Link>/)?.[0] ?? "";
    const impact =
      hero.match(/<Link\s+href="#impact"[\s\S]*?<\/Link>/)?.[0] ?? "";
    expect(contact).toContain("Schedule a Meeting");
    expect(impact).toContain("Explore Impact & Work");
  });

  it("keeps the eyebrow, supporting paragraph and trust bar", () => {
    const text = published(hero);
    expect(text).toContain("Executive Operations");
    expect(text).toContain("Growth");
    expect(text).toContain("AI Systems");
    expect(text).toContain("{PROFILE.supporting}");
    for (const item of [
      "Bangladesh-Based · Global Reach",
      "8 Expertise Modules",
      "AI & CRM Systems",
      "UK/Global Higher Ed",
    ]) {
      expect(text).toContain(item);
    }
    const trustBar = hero
      .match(/const TRUST_BAR = \[([\s\S]*?)\];/)?.[1]
      .match(/"([^"]+)"/g)
      ?.map((item) => item.slice(1, -1));
    expect(trustBar).toEqual([
      "Bangladesh-Based · Global Reach",
      "8 Expertise Modules",
      "AI & CRM Systems",
      "UK/Global Higher Ed",
    ]);
  });

  it("keeps the section anchor", () => {
    expect(hero).toContain('id="home"');
  });
});

describe("hero claims", () => {
  it("publishes none of the claims the owner withdrew", () => {
    for (const [name, source] of [
      ["hero", hero],
      ["operating model section", model],
      ["footer", footer],
    ] as const) {
      const text = published(source);
      for (const pattern of WITHDRAWN) {
        expect(pattern.test(text), `${name} must not match ${pattern}`).toBe(
          false,
        );
      }
    }
  });
});

describe("operating model section", () => {
  it("keeps the eight domains around the core", () => {
    const block =
      model.match(/const DOMAINS = \[([\s\S]*?)\] as const;/)?.[1] ?? "";
    const labels = [...block.matchAll(/label: "([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(labels).toEqual([
      "Operations",
      "Sales",
      "Education",
      "Partnerships",
      "AI",
      "CRM",
      "Marketing",
      "Teams",
    ]);
    expect(published(model)).toContain("Al Aminn");
    expect(published(model)).toContain("Complexity");
    expect(published(model)).toContain("Clarity");
  });

  it("is a flat, server-rendered section with a text alternative", () => {
    expect(published(model)).not.toMatch(/<canvas|webgl/i);
    expect(model).not.toContain('"use client"');
    expect(model).toContain(
      'aria-label="The eight operating model domains around the core"',
    );
    expect(published(model)).toContain("eight connected domains");
  });

  it("renders the hero copy on the server, without a client boundary", () => {
    expect(hero).not.toContain('"use client"');
    expect(hero).not.toContain("framer-motion");
    // Nothing may start hidden and wait for JavaScript to reveal it.
    expect(hero).not.toMatch(/initial=\{\{|opacity:\s*0\b/);
  });
});

describe("floating chrome", () => {
  it("steps aside for the hero's actions", () => {
    expect(hero).toContain("data-hero-chrome");
    expect(chrome).toContain("[data-hero-chrome]");
  });
});
