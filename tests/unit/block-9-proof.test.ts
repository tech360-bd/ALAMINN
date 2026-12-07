import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PhotoGallery } from "@/components/site/sections/photo-gallery";
import { LinkedInRecommendations } from "@/components/site/sections/linkedin-recommendations";
import { GALLERY_ITEMS } from "@/lib/site-data";
import type { LinkedInEndorsement } from "@/lib/endorsements";

/**
 * Block 9 — Proof: the gallery and the recommendations.
 *
 * The server HTML is what a visitor without JavaScript reads, so the
 * gallery must be complete there. The depth language is plain CSS, and the
 * tests below check that every 3D transform sits behind
 * `(hover: hover) and (prefers-reduced-motion: no-preference)`.
 */

const GALLERY_SOURCE = "src/components/site/sections/photo-gallery.tsx";
const RECOMMENDATIONS_SOURCE =
  "src/components/site/sections/linkedin-recommendations.tsx";
const CSS = readFileSync("src/app/globals.css", "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const HOVER = "@media (hover: hover)";
const HOVER_MOTION =
  "@media (hover: hover) and (prefers-reduced-motion: no-preference)";
const REDUCED = "@media (prefers-reduced-motion: reduce)";

type Rule = { media: string[]; selector: string; body: string };

/** Flatten a stylesheet into style rules with the media queries around them. */
function styleRules(css: string): Rule[] {
  const out: Rule[] = [];
  const stack: string[] = [];
  let buf = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "{") {
      const prelude = buf.replace(/\s+/g, " ").trim();
      buf = "";
      if (prelude.startsWith("@")) {
        stack.push(prelude);
        continue;
      }
      let depth = 1;
      let j = i + 1;
      for (; j < css.length && depth > 0; j++) {
        if (css[j] === "{") depth++;
        else if (css[j] === "}") depth--;
      }
      out.push({
        media: stack.filter((s) => s.startsWith("@media")),
        selector: prelude,
        body: css.slice(i + 1, j - 1),
      });
      i = j - 1;
    } else if (ch === "}") {
      buf = "";
      stack.pop();
    } else if (ch === ";") {
      buf = "";
    } else {
      buf += ch;
    }
  }
  return out;
}

const rules = styleRules(CSS);
const depthRules = rules.filter((r) => /\.(pg|rec)-/.test(r.selector));

/** Block and line comments are not published text. */
function published(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
}

function decode(html: string): string {
  return html
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/** A rendering fixture. The site never ships it. */
const ENDORSEMENT: LinkedInEndorsement = {
  id: "fixture-1",
  quote: "Fixture quote used only to render a card in this test.",
  name: "Fixture Person",
  role: "Fixture role",
  organization: "Fixture organization",
  linkedinUrl: "",
  date: "2025-11-04",
  consented: true,
};

describe("PhotoGallery", () => {
  const html = renderToStaticMarkup(createElement(PhotoGallery));
  const text = decode(html);

  it("shows the seven photos, each once", () => {
    expect(GALLERY_ITEMS).toHaveLength(7);
    expect(new Set(GALLERY_ITEMS.map((i) => i.src)).size).toBe(7);
    expect(html.match(/class="pg-card pg-rise /g)).toHaveLength(7);
    for (const item of GALLERY_ITEMS) {
      expect(existsSync(`public${item.src}`), item.src).toBe(true);
    }
  });

  it("keeps every alt text and caption", () => {
    const alts = [...html.matchAll(/alt="([^"]*)"/g)].map((m) => decode(m[1]));
    expect(alts).toEqual(GALLERY_ITEMS.map((i) => i.alt));
    for (const item of GALLERY_ITEMS) {
      expect(text).toContain(item.caption);
    }
  });

  it("keeps the heading, its label and the five filters", () => {
    expect(html).toContain('aria-labelledby="gallery-heading"');
    expect(html).toContain('id="gallery-heading"');
    expect(text).toContain("Workspace, projects & moments");
    expect(html.match(/aria-pressed="(true|false)"/g)).toHaveLength(5);
    for (const label of ["All", "Portrait", "Workspace", "Project", "Event"]) {
      expect(text).toContain(`>${label}</button>`);
    }
  });

  it("is complete without JavaScript", () => {
    // Nothing waits for a script to become visible.
    expect(html).not.toMatch(/style="[^"]*opacity/);
    expect(html).not.toMatch(/style="[^"]*transform/);
  });

  it("tiles the grid without a hole at any width", () => {
    // One tall feature, five squares and one wide band. Every cell has to be
    // covered: the row heights are explicit so the feature can span two rows,
    // and the cards fill their cell instead of setting their own aspect-ratio.
    const grid = html.match(/class="[^"]*pg-grid[^"]*"/)?.[0] ?? "";
    expect(grid, "explicit row heights").toMatch(/auto-rows-\[\d+px\]/);
    expect(html).not.toContain("aspect-square");
    expect(html).not.toContain("aspect-[16/10]");
    expect(html).not.toContain("aspect-[3/4]");

    const span = (item: (typeof GALLERY_ITEMS)[number]) => item.span ?? "default";
    const count = (s: string) => GALLERY_ITEMS.filter((i) => span(i) === s).length;
    // Two-column phones: the feature runs full width, the five squares take
    // one column each and the wide band closes with one — an even eight
    // cells, so the grid ends flush.
    expect(count("tall") * 2 + count("default") + count("wide")).toBe(8);
    // Three columns: the feature spans two columns on tablet and one column
    // by two rows on desktop, either way two cells; the wide band takes two
    // and the five squares one — nine cells in three full rows.
    expect(count("tall") * 2 + count("default") + count("wide") * 2).toBe(9);
    expect(count("tall")).toBe(1);
  });

  it("gives every card a photo plane, a caption plane and a zoom hint", () => {
    for (const cls of ["pg-card__media", "pg-card__caption", "pg-card__hint"]) {
      expect(html.match(new RegExp(cls, "g")), cls).toHaveLength(7);
    }
  });

  it("renders without a client-side animation library", () => {
    const source = published(readFileSync(GALLERY_SOURCE, "utf8"));
    expect(source).not.toMatch(/framer-motion/);
    expect(source).not.toMatch(/AnimatePresence/);
    expect(source).not.toMatch(/whileInView/);
    expect(source).not.toMatch(/motion\./);
  });
});

describe("LinkedInRecommendations", () => {
  it("renders nothing without recommendations and without a profile", () => {
    expect(
      renderToStaticMarkup(
        createElement(LinkedInRecommendations, { items: [], profileUrl: "" }),
      ),
    ).toBe("");
  });

  it("keeps the recommendation text, its link and the consent notice", () => {
    const html = renderToStaticMarkup(
      createElement(LinkedInRecommendations, {
        items: [ENDORSEMENT],
        profileUrl: "https://www.linkedin.com/in/fixture",
      }),
    );
    const text = decode(html);
    expect(html).toContain("rec-grid");
    expect(html.match(/class="rec-card /g)).toHaveLength(1);
    expect(html).toContain("rec-card__mark");
    expect(html).toContain("rec-card__avatar");
    expect(text).toContain(`“${ENDORSEMENT.quote}”`);
    expect(text).toContain(ENDORSEMENT.name);
    expect(text).toContain(`${ENDORSEMENT.role} · ${ENDORSEMENT.organization}`);
    expect(text).toContain("Nov 2025");
    // Without its own permalink the card links to the profile.
    expect(html).toContain('href="https://www.linkedin.com/in/fixture"');
    expect(text).toContain("Published with consent.");
    expect(text).toContain(
      "Quotes are reproduced as written on LinkedIn — never rewritten or generated.",
    );
  });

  it("keeps the profile panel when there are no recommendations", () => {
    const html = renderToStaticMarkup(
      createElement(LinkedInRecommendations, {
        items: [],
        profileUrl: "https://www.linkedin.com/in/fixture",
      }),
    );
    const text = decode(html);
    expect(html).toContain("rec-panel");
    expect(html).toContain("rec-panel__icon");
    expect(text).toContain("Recommendations on LinkedIn");
    expect(text).toContain("No recommendations are republished here yet.");
    expect(html).toContain('href="https://www.linkedin.com/in/fixture"');
  });

  it("changes only class names", () => {
    const source = published(readFileSync(RECOMMENDATIONS_SOURCE, "utf8"));
    // No data source, URL or condition was touched.
    expect(source).toContain("if (!hasItems && !hasProfile) return null;");
    expect(source).toContain("const href = item.linkedinUrl || profileUrl;");
    expect(source).not.toMatch(/framer-motion/);
  });
});

describe("Block 9 depth language", () => {
  it("uses perspective, translateZ, rotateX/Y, backface-visibility, box-shadow and pseudo-elements", () => {
    const all = depthRules.map((r) => `${r.selector} ${r.body}`).join("\n");
    for (const token of [
      "perspective:",
      "translate3d(",
      "translateZ(",
      "rotateX(",
      "rotateY(",
      "backface-visibility: hidden",
      "box-shadow:",
      "::before",
      "::after",
    ]) {
      expect(all, token).toContain(token);
    }
  });

  it("keeps every 3D transform behind hover and motion", () => {
    const moving = depthRules.filter((r) =>
      /rotate[XY]\(|translate3d\(|perspective:/.test(r.body),
    );
    expect(moving.length).toBeGreaterThan(0);
    for (const rule of moving) {
      expect(rule.media, rule.selector).toContain(HOVER_MOTION);
    }
  });

  it("rests flat: the only depth outside that query is the hidden floor shadow", () => {
    const resting = depthRules.filter(
      (r) => !r.media.includes(HOVER_MOTION) && /translateZ\(/.test(r.body),
    );
    expect(resting.map((r) => r.selector)).toEqual([".pg-card::before"]);
    expect(resting[0].body).toMatch(/opacity:\s*0/);

    // No 3D rendering context at rest either: the card, its photo plane and
    // its caption plane only become one while the effect is allowed.
    const context = depthRules.filter(
      (r) =>
        !r.media.includes(HOVER_MOTION) &&
        /transform-style|backface-visibility/.test(r.body),
    );
    expect(context.map((r) => r.selector)).toEqual([]);
  });

  it("never lets a hover shadow replace a focus ring", () => {
    // Keyboard focus stays flat: no rule for :focus-visible moves a card or
    // writes its box-shadow, which is where Tailwind draws the ring.
    const focus = depthRules.filter(
      (r) => r.selector.includes(":focus-visible") && /box-shadow|transform:/.test(r.body),
    );
    expect(focus).toEqual([]);

    // A hover shadow is composed with the ring variables.
    const hoverShadow = depthRules.filter(
      (r) => r.selector.includes(":hover") && /box-shadow:/.test(r.body),
    );
    expect(hoverShadow.length).toBeGreaterThan(0);
    for (const rule of hoverShadow) {
      expect(rule.body, rule.selector).toContain("var(--tw-ring-shadow");
    }
  });

  it("paints the caption backing over the photo and under the glare", () => {
    // A stacking order the browser cannot reinterpret: the photo plane is
    // its own stacking context, the photo is at 0, the backing at 1 and the
    // glare at 2. Without it the backing sits behind the photo and the
    // white caption text loses its contrast.
    const media = depthRules.find((r) => r.selector === ".pg-card__media");
    expect(media?.body).toMatch(/isolation:\s*isolate/);
    const photo = depthRules.find((r) => r.selector === ".pg-card__img");
    expect(photo?.body).toMatch(/z-index:\s*0/);
    const backing = depthRules.find(
      (r) => r.selector === ".pg-card__media::before",
    );
    expect(backing?.body).toMatch(/z-index:\s*1/);
    const glare = depthRules.find((r) => r.selector === ".pg-card__media::after");
    expect(glare?.body).toMatch(/z-index:\s*2/);
  });

  it("shows the caption without hover, and reveals it on hover and on focus with a pointer", () => {
    const rest = depthRules.find(
      (r) =>
        r.media.length === 0 &&
        r.selector === ".pg-card__caption, .pg-card__media::before",
    );
    expect(rest?.body).toMatch(/opacity:\s*1/);

    const hover = depthRules.filter(
      (r) => r.media.includes(HOVER) && r.selector.includes(".pg-card__caption"),
    );
    expect(hover.some((r) => /opacity:\s*0/.test(r.body))).toBe(true);
    expect(
      hover.some(
        (r) =>
          r.selector.includes(".pg-card:hover .pg-card__caption") &&
          /opacity:\s*1/.test(r.body),
      ),
    ).toBe(true);
    expect(
      hover.some((r) =>
        r.selector.includes(".pg-card:focus-visible .pg-card__caption"),
      ),
    ).toBe(true);
  });

  it("stops the reveal for reduced motion", () => {
    const reduced = depthRules.find(
      (r) => r.media.includes(REDUCED) && r.selector === ".pg-rise",
    );
    expect(reduced?.body).toMatch(/animation:\s*none/);
  });

  it("adds no 3D or animation library", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const name of [
      "three",
      "@react-three/fiber",
      "@react-three/drei",
      "gsap",
      "@gsap/react",
      "animejs",
      "lottie-react",
    ]) {
      expect(Object.keys(deps), name).not.toContain(name);
    }
  });
});
