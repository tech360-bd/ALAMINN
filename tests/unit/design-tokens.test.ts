import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Guards the design tokens in src/app/globals.css.
 *
 * The stylesheet used to reference `var(--ink-50)` … `var(--ink-900)` in
 * forty-four places while only `--color-ink-*` was defined, so those rules
 * resolved to nothing. This test fails when a custom property is referenced
 * without a fallback and is not defined in the stylesheet.
 */

const css = readFileSync("src/app/globals.css", "utf8");

/** Custom properties that are supplied from outside the stylesheet. */
const EXTERNAL = new Map<string, string>([
  ["--font-inter", "next/font/local in src/app/layout.tsx"],
  ["--font-manrope", "next/font/local in src/app/layout.tsx"],
  ["--font-dm-serif", "next/font/local in src/app/layout.tsx"],
  ["--font-mono", "Tailwind default theme (the stylesheet must not override it)"],
  ["--cx", "inline style on .confetti-dot"],
  ["--cy", "inline style on .confetti-dot"],
]);

const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));

const TYPE_ROLES = [
  "display",
  "page-title",
  "section",
  "subsection",
  "card-title",
  "body",
  "secondary",
  "label",
  "meta",
  "kpi",
  "code",
] as const;

describe("design tokens", () => {
  it("defines every custom property it references without a fallback", () => {
    const missing = new Map<string, number>();
    for (const match of css.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
      const [, name, fallback] = match;
      if (fallback || defined.has(name) || EXTERNAL.has(name)) continue;
      missing.set(name, (missing.get(name) ?? 0) + 1);
    }
    expect([...missing.entries()]).toEqual([]);
  });

  it("only relies on external custom properties that are documented", () => {
    for (const [name, source] of EXTERNAL) {
      expect(source.length, name).toBeGreaterThan(0);
    }
    // A font token must not be re-pointed at a font the app does not load.
    expect(css).not.toMatch(/--font-mono\s*:/);
  });

  it("has one type-scale token and utility per role", () => {
    for (const role of TYPE_ROLES) {
      expect(css, `--type-${role}`).toMatch(new RegExp(`--type-${role}:`));
      expect(css, `.type-${role}`).toMatch(new RegExp(`\\.type-${role}\\s*\\{`));
    }
  });

  it("keeps the dark-mode adaptation block free of colour literals", () => {
    const start = css.indexOf("/* === Dark-mode adaptation for the brand ramps ===");
    const end = css.indexOf("/* Premium button hover sheen */");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = css.slice(start, end);
    const literals = block.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) ?? [];
    expect(literals).toEqual([]);
    // Every colour declaration in the block reads a token.
    const declarations = [...block.matchAll(/\{([^}]*)\}/g)].flatMap((match) =>
      [...match[1].matchAll(/([\w-]+):\s*([^;]+);/g)].map((declaration) => ({
        property: declaration[1],
        value: declaration[2].trim(),
      })),
    );
    const colourProperties = new Set(["background", "background-color", "border-color", "color", "--tw-ring-color"]);
    const colourDeclarations = declarations.filter((declaration) => colourProperties.has(declaration.property));
    expect(colourDeclarations.length).toBeGreaterThanOrEqual(80);
    for (const { value } of colourDeclarations) {
      expect(value, value).toMatch(/var\(--/);
    }
  });

  it("declares each dark ramp token used by the adaptation block", () => {
    const darkBlock = css.slice(css.indexOf("\n.dark {"), css.indexOf("\n@layer base"));
    const start = css.indexOf("/* === Dark-mode adaptation for the brand ramps ===");
    const end = css.indexOf("/* Premium button hover sheen */");
    const used = new Set([...css.slice(start, end).matchAll(/var\((--dark-[\w-]+)\)/g)].map((match) => match[1]));
    expect(used.size).toBeGreaterThan(20);
    for (const token of used) {
      expect(darkBlock, token).toContain(`${token}:`);
    }
  });
});
