import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROFILE } from "@/lib/site-data";

/**
 * Guards the content and the claim rules of the homepage hero (Block 1).
 *
 * The hero is the one place where wording is hand-set around the gradient
 * spans, so the headline is compared with `PROFILE.headline` here instead of
 * being read from it. The claims the owner withdrew must not come back in the
 * hero, in its diagram or in the footer that ships with the same page.
 */

const hero = readFileSync("src/components/site/sections/hero.tsx", "utf8");
const model = readFileSync("src/components/site/operating-model.tsx", "utf8");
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
    const text = h1
      .replace(/>\s+</g, "><")
      .replace(/\{"\s*"\}/g, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    expect(text).toBe(PROFILE.headline);
  });

  it("keeps both actions and their anchors", () => {
    const contact =
      hero.match(/<Link\s+href="#contact"[\s\S]*?<\/Link>/)?.[0] ?? "";
    const projects =
      hero.match(/<Link\s+href="#projects"[\s\S]*?<\/Link>/)?.[0] ?? "";
    expect(contact).toContain("Schedule a Strategic Conversation");
    expect(projects).toContain("Explore the Ecosystem");
  });

  it("keeps the eyebrow, supporting paragraph, differentiators and trust row", () => {
    const text = published(hero);
    expect(text).toContain("Executive Operations");
    expect(text).toContain("Growth");
    expect(text).toContain("AI Systems");
    expect(text).toContain("{PROFILE.supporting}");
    expect(text).toContain("{PROFILE.trustLine}");
    expect(text).toContain("Evidence-controlled publishing");
    expect(text).toContain("Verified operating context");
    expect(text).toContain("No fabricated metrics");
    const differentiators = hero
      .match(/const DIFFERENTIATORS = \[([\s\S]*?)\];/)?.[1]
      .match(/"([^"]+)"/g)
      ?.map((item) => item.slice(1, -1));
    expect(differentiators).toEqual([
      "Bangladesh-based",
      "Global reach",
      "8 expertise modules",
    ]);
  });

  it("keeps the section anchor and the scroll cue", () => {
    expect(hero).toContain('id="home"');
    expect(published(hero)).toContain("Scroll to explore");
  });
});

describe("hero claims", () => {
  it("publishes none of the claims the owner withdrew", () => {
    for (const [name, source] of [
      ["hero", hero],
      ["operating model", model],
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

describe("operating model", () => {
  it("keeps the eight domains around the centre", () => {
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

  it("is plain markup with a text alternative and a pause control", () => {
    expect(published(model)).not.toMatch(/<canvas|webgl|three/i);
    expect(model).toContain('role="img"');
    expect(model).toContain("aria-label=");
    expect(published(model)).toContain("Pause motion");
    expect(published(model)).toContain("Play motion");
    expect(published(model)).toContain("prefers-reduced-motion");
  });

  it("renders the hero copy on the server, without a client boundary", () => {
    expect(hero).not.toContain('"use client"');
    expect(hero).not.toContain("framer-motion");
    // Nothing may start hidden and wait for JavaScript to reveal it.
    expect(hero).not.toMatch(/initial=\{\{|opacity:\s*0\b/);
  });
});

describe("floating chrome", () => {
  it("steps aside for the hero's actions and diagram", () => {
    expect(hero).toContain("data-hero-chrome");
    expect(model).toContain("data-hero-chrome");
    expect(chrome).toContain("[data-hero-chrome]");
  });
});
