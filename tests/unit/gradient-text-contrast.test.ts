import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Gradient text is still text.
 *
 * `--grad-momentum` is clipped to the glyphs in a dozen headings via
 * `.text-grad-momentum`, and `.hero-text-intelligent` animates its own
 * gradient. Both used to fade through warm tints that are far too light to
 * read: #FF751F is 2.69:1 on white and #FFB27E is 1.76:1, against a 3:1
 * minimum for large text. The headline was legible most of the time and
 * washed out for the rest of every animation cycle — exactly the kind of
 * defect a screenshot at the wrong moment hides.
 *
 * This pins the rule: every stop of a gradient that is painted onto text must
 * clear 3:1 against white.
 */
const MIN_LARGE_TEXT_CONTRAST = 3;

function luminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastOnWhite(hex: string): number {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
  const light = luminance(r, g, b);
  const white = 1;
  const [hi, lo] = [Math.max(light, white), Math.min(light, white)];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every #rrggbb in a CSS fragment. */
function hexStops(fragment: string): string[] {
  return [...fragment.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0]);
}

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** CSS with comments removed, so an explanatory colour never looks like a stop. */
const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Pull the declaration block of a rule by selector. */
function block(selector: string): string {
  const start = declarations.indexOf(`${selector} {`);
  expect(start, `${selector} exists`).toBeGreaterThan(-1);
  return declarations.slice(start, declarations.indexOf("}", start));
}

describe("gradient text keeps large-text contrast", () => {
  it("--grad-momentum has no stop lighter than 3:1 on white", () => {
    const token = /--grad-momentum:\s*([^;]+);/.exec(declarations);
    expect(token, "--grad-momentum is defined").not.toBeNull();
    const stops = hexStops(token![1]);
    expect(stops.length).toBeGreaterThan(1);
    for (const stop of stops) {
      expect(
        contrastOnWhite(stop),
        `${stop} in --grad-momentum is ${contrastOnWhite(stop).toFixed(2)}:1 on white`,
      ).toBeGreaterThanOrEqual(MIN_LARGE_TEXT_CONTRAST);
    }
  });

  it("the hero shimmer sweep stays above 3:1", () => {
    const rule = block(".hero-text-intelligent");
    for (const stop of hexStops(rule)) {
      expect(
        contrastOnWhite(stop),
        `${stop} in .hero-text-intelligent is ${contrastOnWhite(stop).toFixed(2)}:1 on white`,
      ).toBeGreaterThanOrEqual(MIN_LARGE_TEXT_CONTRAST);
    }
  });

  it("the connected-heading gradient stays above 3:1", () => {
    const rule = block(".hero-text-connected");
    for (const stop of hexStops(rule)) {
      expect(
        contrastOnWhite(stop),
        `${stop} in .hero-text-connected is ${contrastOnWhite(stop).toFixed(2)}:1 on white`,
      ).toBeGreaterThanOrEqual(MIN_LARGE_TEXT_CONTRAST);
    }
  });
});
