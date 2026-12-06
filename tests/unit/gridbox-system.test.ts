import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the gridbox system: one colour code for the small boxes inside
 * every card grid, and one alignment rule.
 *
 * The colour code is only useful if the label on each tinted box is
 * readable, so the contrast of every label/box and value/box pair is
 * computed here from the stylesheet's own ramp values.
 */

const css = readFileSync("src/app/globals.css", "utf8");
/** The module without its comments, so a check sees code and not prose. */
const gridbox = readFileSync("src/components/site/gridbox.tsx", "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  " ",
);

/** Tailwind v4 defaults; the brand ramps for blue, orange and ink are in globals.css. */
const TAILWIND = {
  "--color-emerald-50": "#ECFDF5",
  "--color-emerald-700": "#047857",
} as const;

function token(name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  const value = match?.[1] ?? (TAILWIND as Record<string, string>)[name];
  if (!value) throw new Error(`token ${name} is not defined`);
  return value;
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** tone → [box surface, label step] in the light theme. */
const TONES = {
  challenge: ["--color-orange-50", "--color-orange-800"],
  solution: ["--color-blue-50", "--color-blue-700"],
  outcome: ["--color-emerald-50", "--color-emerald-700"],
  meta: ["--color-ink-50", "--color-ink-500"],
} as const;

describe("gridbox colour code", () => {
  it("defines exactly the four tones", () => {
    for (const tone of Object.keys(TONES)) {
      expect(gridbox, tone).toMatch(new RegExp(`\\b${tone}:`));
    }
    expect(Object.keys(TONES)).toEqual(["challenge", "solution", "outcome", "meta"]);
  });

  it("gives every label at least 4.5:1 on its box (WCAG AA, light theme)", () => {
    for (const [tone, [surface, label]] of Object.entries(TONES)) {
      const ratio = contrast(token(surface), token(label));
      expect(ratio, `${tone}: ${label} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("gives the value text at least 4.5:1 on every box (WCAG AA, light theme)", () => {
    for (const [tone, [surface]] of Object.entries(TONES)) {
      const ratio = contrast(token(surface), token("--color-ink-700"));
      expect(ratio, `${tone}: ink-700 on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses the darker label step the earlier labels were missing", () => {
    // `text-ink-400` on white was 2.58:1 and `text-orange-700` on orange-50
    // was 4.04:1; neither passes for 10px text.
    expect(contrast("#FFFFFF", token("--color-ink-400"))).toBeLessThan(4.5);
    expect(contrast(token("--color-orange-50"), token("--color-orange-700"))).toBeLessThan(4.5);
    expect(gridbox).not.toMatch(/text-ink-400/);
    expect(gridbox).not.toMatch(/text-orange-700/);
  });
});

describe("gridbox alignment", () => {
  it("pins the footer of every card to the bottom", () => {
    expect(css).toMatch(/\.gb-card\s*\{[\s\S]*?flex-direction:\s*column/);
    expect(css).toMatch(/\.gb-card\s*>\s*\.gb-foot\s*\{\s*margin-top:\s*auto/);
  });

  it("shares the card rows with the grid only where subgrid is supported", () => {
    const start = css.indexOf("@supports (grid-template-rows: subgrid)");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("/* ─── Without JavaScript", start));
    expect(block).toMatch(/\.gb-grid\s*\{\s*row-gap:\s*0/);
    expect(block).toMatch(/grid-template-rows:\s*subgrid/);
    for (const rows of [2, 3, 4, 5, 6, 7, 9, 10]) {
      expect(block, `gb-card--${rows}`).toMatch(
        new RegExp(`\\.gb-card--${rows}\\s*\\{\\s*grid-row:\\s*span ${rows}`),
      );
    }
  });

  it("puts gb-grid on the parent of every card that spans rows", () => {
    const dir = "src/components/site/sections";
    const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
    const withRows = files.filter((f) => readFileSync(`${dir}/${f}`, "utf8").includes("gb-card--"));
    expect(withRows.length).toBeGreaterThanOrEqual(8);
    for (const file of withRows) {
      const source = readFileSync(`${dir}/${file}`, "utf8");
      expect(source, file).toContain("gb-grid");
      expect(source, file).toMatch(/gb-card gb-card--\d/);
    }
  });
});

describe("gridbox dark surfaces", () => {
  it("defines the four tones for a surface that is dark in both themes", () => {
    for (const name of ["TONE_BOX_DARK", "TONE_LABEL_DARK", "TONE_PILL_DARK", "TONE_ICON_DARK"]) {
      const start = gridbox.indexOf(`export const ${name}`);
      expect(start, name).toBeGreaterThan(-1);
      const block = gridbox.slice(start, gridbox.indexOf("};", start));
      for (const tone of Object.keys(TONES)) {
        expect(block, `${name}.${tone}`).toMatch(new RegExp(`\\b${tone}:`));
      }
    }
  });

  it("lets a bit box and a field row read either surface", () => {
    expect(gridbox).toMatch(/surface\?: Surface/);
    expect(gridbox).toMatch(/onDark \? TONE_BOX_DARK\[tone\] : TONE_BOX\[tone\]/);
  });
});

describe("gridbox scope", () => {
  /** Every .tsx file under a directory. */
  function tsxFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return tsxFiles(path);
      return entry.name.endsWith(".tsx") ? [path] : [];
    });
  }

  it("stays on the homepage: no route under src/app imports the system", () => {
    const using = tsxFiles("src/app").filter((file) =>
      /from\s+"[^"]*gridbox"/.test(readFileSync(file, "utf8")),
    );
    expect(using).toEqual([]);
  });
});
