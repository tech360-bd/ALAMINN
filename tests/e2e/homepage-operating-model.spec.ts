import { expect, test } from "@playwright/test";

/**
 * The operating-model diagram paints its eight domain labels inside a CSS 3D
 * scene. Both labels and core are transformed, so a label can measure as
 * visible, unoccluded and correctly coloured while painting zero pixels: the
 * element's box is 0x0 and the browser flattens it out of the 3D context and
 * culls the overflowing text.
 *
 * DOM assertions cannot see that, and the diagram's `aria-label` keeps screen
 * readers correct either way, so this asserts on painted pixels instead.
 * Verified to fail with the regression (0 dark pixels on all eight labels).
 */

/**
 * A blank label renders as an empty plate, so the failure mode is zero dark
 * pixels. The smallest real label ("AI", two glyphs at 12px) paints ~12, so a
 * threshold of 1 separates "painted something" from "painted nothing" without
 * being sensitive to glyph count or viewport.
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

/** Number of pixels darker than the label's own background halo. */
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

test.describe("operating model diagram", () => {
  test("every domain label actually paints", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const scene = page.locator(".om-scene").first();
    await scene.scrollIntoViewIfNeeded();
    // The scene animates in; letting it settle avoids sampling mid-transition.
    await page.waitForTimeout(900);

    const labels = page.locator(".om-node__text");
    const count = await labels.count();
    expect(count, "the diagram should render one label per domain").toBeGreaterThanOrEqual(8);

    const blank: string[] = [];
    for (let i = 0; i < count; i++) {
      const label = labels.nth(i);
      const box = await label.boundingBox();
      if (!box || box.width < 1 || box.height < 1) continue;
      const shot = await page.screenshot({
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
      if (darkPixels(decodePng(shot)) < LABEL_MIN_DARK_PX) blank.push((await label.innerText()).trim());
    }

    expect(blank, `domain labels that painted nothing: ${blank.join(", ")}`).toEqual([]);
  });

  test("the core name stays at or above the 12px floor", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator(".om-scene").first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);

    const sizes = await page.evaluate(() =>
      [".om-core__name", ".om-core__tag", ".om-node__text"].map((sel) => {
        const el = document.querySelector(sel);
        return { sel, px: el ? parseFloat(getComputedStyle(el).fontSize) : 0 };
      }),
    );

    for (const { sel, px } of sizes) {
      expect(px, `${sel} should not fall below 12px`).toBeGreaterThanOrEqual(12);
    }
  });

  test("labels stay inside the viewport", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator(".om-scene").first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);

    const outside = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return [...document.querySelectorAll(".om-node__text")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.left < -2 || r.right > vw + 2);
        })
        .map((el) => el.textContent || "");
    });

    expect(outside, `labels outside the viewport: ${outside.join(", ")}`).toEqual([]);
  });
});
