import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * SkillsRadar — the axis labels are SVG text centred on the axis ends, so
 * the drawing box has to be wider than the chart itself or the longest
 * labels ("Sales Strategy", "CRM & Digital") run past the edge and are cut
 * off. That is a rendering bug no assertion caught before, so these tests
 * pin the geometry instead.
 */

const SOURCE = readFileSync("src/components/site/sections/skills-radar.tsx", "utf8");

function number(name: string): number {
  const match = SOURCE.match(new RegExp(`const ${name} = ([\\d.]+);`));
  expect(match, `${name} is declared`).toBeTruthy();
  return Number(match![1]);
}

describe("SkillsRadar", () => {
  it("draws inside a box wider than the chart, with room for the labels", () => {
    const chart = number("SIZE");
    const viewWidth = number("VIEW_W");
    // Each side keeps at least 55 units, which is wider than half of
    // "Sales Strategy" at the label size.
    const margin = (viewWidth - chart) / 2;
    expect(margin).toBeGreaterThanOrEqual(55);
  });

  it("places the labels outside the outer ring but inside the box", () => {
    const radius = number("MAX_RADIUS");
    const labelRadius = number("LABEL_RADIUS");
    expect(labelRadius).toBeGreaterThan(1);
    expect(labelRadius).toBeLessThan(1.3);
    // The label radius must still leave the margin the labels need.
    const overhang = radius * labelRadius - radius;
    const margin = (number("VIEW_W") - number("SIZE")) / 2;
    expect(overhang).toBeLessThan(margin);
  });

  it("centres the chart in the viewBox so the margins are even", () => {
    expect(SOURCE).toMatch(
      /translate\(\$?\{?\(VIEW_W - SIZE\) \/ 2\}? \$?\{?\(VIEW_H - SIZE\) \/ 2\}?\)/,
    );
  });

  it("keeps the self-declared values honest and in range", () => {
    const values = [...SOURCE.matchAll(/value: (\d+),/g)].map((m) => Number(m[1]));
    expect(values).toHaveLength(6);
    for (const value of values) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });
});
