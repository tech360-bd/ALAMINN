import { expect, test } from "@playwright/test";

/**
 * The operating model used to be a CSS 3D circular diagram crowded into the
 * hero. That component was removed in the premium homepage redesign: the
 * model now lives in its own flat section (`#operating-model`) further down
 * the page as a hairline grid — one accountable core and the eight domains
 * around it (`OperatingModelSection`). The old `.om-scene` / `.om-node__text`
 * selectors no longer exist anywhere in `src/`, so this spec pins the new
 * section instead: every domain label renders, paints real pixels (a label
 * can measure as visible while painting nothing — DOM assertions alone
 * cannot see that), stays at or above the 12px floor, and stays inside the
 * viewport.
 */

const DOMAINS = [
  "Operations",
  "Sales",
  "Education",
  "Partnerships",
  "AI",
  "CRM",
  "Marketing",
  "Teams",
];

/**
 * A blank label renders as an empty plate, so the failure mode is zero dark
 * pixels. The smallest real label ("AI", two glyphs) paints far more than
 * the threshold of 1, which separates "painted something" from "painted
 * nothing" without being sensitive to glyph count or viewport.
 */
const LABEL_MIN_DARK_PX = 1;

type Rgb = { data: Buffer; stride: number; ch: number; w: number; h: number };

/**
 * Decode a PNG screenshot to raw pixels. Playwright has no image-decoding
 * helper and the repo carries no image library, so this handles the subset of
 * PNG that Chromium emits: 8-bit RGB or RGBA, no interlace.
 */
function decodePng(buf: Buffer): Rgb {
  let pos = 8;
  let w = 0;
  let h = 0;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === "IDAT") {
      idat.push(data);
    }
    pos += 12 + len;
  }
  const zlib = require("node:zlib") as typeof import("node:zlib");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = w * ch;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0;
      const b = prev[x];
      const c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
  }
  return { data: out, stride, ch, w, h };
}

/** Number of pixels darker than the labels' own background. */
function darkPixels({ data, stride, ch, w, h }: Rgb): number {
  let dark = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * stride + x * ch;
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (lum < 120) dark++;
    }
  }
  return dark;
}

test.describe("operating model section", () => {
  test("renders the flat section with the core and eight domains", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const section = page.locator("#operating-model");
    await expect(section).toBeVisible();
    await section.scrollIntoViewIfNeeded();

    // The removed 3D diagram must not come back.
    await expect(page.locator(".om-scene")).toHaveCount(0);
    await expect(page.locator(".om-node__text")).toHaveCount(0);

    await expect(section).toContainText("Operating Model");
    await expect(section).toContainText("Complexity");
    await expect(section).toContainText("Clarity");
    await expect(section).toContainText("Al Aminn");

    const items = section.locator("ul > li");
    await expect(items).toHaveCount(8);
    for (const domain of DOMAINS) {
      await expect(items.locator("h3", { hasText: domain }).first()).toBeVisible();
    }
  });

  test("every domain label actually paints", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const section = page.locator("#operating-model");
    await section.scrollIntoViewIfNeeded();
    // The section can animate in (“rise-in”); letting it settle avoids
    // sampling mid-transition.
    await page.waitForTimeout(900);

    const labels = section.locator("ul > li h3");
    const count = await labels.count();
    expect(count, "the section should render one label per domain").toBe(8);

    const blank: string[] = [];
    for (let i = 0; i < count; i++) {
      const label = labels.nth(i);
      const box = await label.boundingBox();
      if (!box || box.width < 1 || box.height < 1) continue;
      // Element screenshot scrolls the label into view first. A page
      // screenshot clipped to the (possibly off-viewport) box throws
      // "Clipped area is either empty or outside the resulting image"
      // on small viewports where most labels start below the fold.
      const shot = await label.screenshot();
      if (darkPixels(decodePng(shot)) < LABEL_MIN_DARK_PX) blank.push((await label.innerText()).trim());
    }

    expect(blank, `domain labels that painted nothing: ${blank.join(", ")}`).toEqual([]);
  });

  test("the core name and labels stay at or above the 12px floor", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("#operating-model").scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);

    const sizes = await page.evaluate(() => {
      const core = [...document.querySelectorAll("#operating-model figure p")].find((el) =>
        el.textContent?.includes("Al Aminn"),
      );
      const label = document.querySelector("#operating-model figure ul li h3");
      const index = document.querySelector("#operating-model figure ul li p");
      return [
        { sel: "core name", px: core ? parseFloat(getComputedStyle(core).fontSize) : 0 },
        { sel: "domain label (h3)", px: label ? parseFloat(getComputedStyle(label).fontSize) : 0 },
        { sel: "domain index", px: index ? parseFloat(getComputedStyle(index).fontSize) : 0 },
      ];
    });

    for (const { sel, px } of sizes) {
      expect(px, `${sel} should not fall below 12px`).toBeGreaterThanOrEqual(12);
    }
  });

  test("labels stay inside the viewport", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("#operating-model").scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);

    const outside = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return [...document.querySelectorAll("#operating-model figure ul li h3")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.left < -2 || r.right > vw + 2);
        })
        .map((el) => el.textContent || "");
    });

    expect(outside, `labels outside the viewport: ${outside.join(", ")}`).toEqual([]);
  });
});
