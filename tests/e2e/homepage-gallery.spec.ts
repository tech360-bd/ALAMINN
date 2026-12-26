import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Block 9 — Proof: the photo gallery. The public homepage needs no
 * credentials, so these tests run against any instance. Each project runs
 * them at its own viewport and the layout test adds the other widths.
 *
 * The suite runs with reduced motion (playwright.config.ts). The 3D hover
 * is therefore checked in a context that allows motion, and the flat
 * fallback is checked on the default page.
 */

const PHOTOS = [
  {
    alt: "Al Aminn — professional portrait",
    caption: "Professional portrait",
    category: "Portrait",
  },
  {
    alt: "Al Aminn seated at a university recruitment desk with a laptop and microphone",
    caption: "At a university recruitment desk",
    category: "Workspace",
  },
  {
    alt: "Al Aminn with a colleague at a formal event",
    caption: "With a colleague at a formal event",
    category: "Event",
  },
  {
    alt: "Al Aminn with colleagues at a formal event",
    caption: "With colleagues at a formal event",
    category: "Event",
  },
  {
    alt: "Al Aminn — lifestyle portrait",
    caption: "Lifestyle portrait — working across contexts",
    category: "Portrait",
  },
  {
    alt: "Al Aminn seated at an outdoor table in the evening",
    caption: "Evening portrait",
    category: "Portrait",
  },
];

// Mirrors GALLERY_ITEMS in src/lib/site-data.ts (six real photos; the
// gallery carries no "Project" category).
const FILTERS = [
  ["Portrait", 3],
  ["Workspace", 1],
  ["Event", 2],
  ["All", 6],
] as const;

const WIDTHS = [360, 390, 768, 1024, 1280, 1440];

const cards = (page: Page) => page.locator("#gallery .pg-card");
const caption = (card: Locator) => card.locator(".pg-card__caption");
const viewer = (page: Page) =>
  page.getByRole("dialog", { name: "Image viewer" });

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.locator("#gallery")).toBeVisible();
  await expect(cards(page)).toHaveCount(6);
}

/** Scroll through the section so every lazy image loads, then wait for them. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    const section = document.getElementById("gallery")!;
    const top = section.getBoundingClientRect().top + window.scrollY;
    for (let y = top; y <= top + section.offsetHeight; y += 300) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo({ top, behavior: "instant" });
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [
            ...document.querySelectorAll<HTMLImageElement>("#gallery img"),
          ].filter((img) => img.complete && img.naturalWidth > 0).length,
      ),
    )
    .toBe(6);
  await revealed(page);
}

/** Wait until the cards' entrance animation has finished and they rest flat. */
async function revealed(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("#gallery .pg-card")].every(
          (card) =>
            getComputedStyle(card).transform === "none" &&
            getComputedStyle(card).opacity === "1",
        ),
      ),
    )
    .toBe(true);
}

/**
 * The caption backing is a pseudo-element, so only pixels can prove that it
 * paints over the photo. The probe paints the backing a colour no photo
 * contains and counts the pixels that reach the screen; a backing behind
 * the photo would show none. The PNG is decoded in the page, so the test
 * needs no image library.
 */
async function backingReachesScreen(page: Page, card: Locator): Promise<number> {
  const probe = await page.addStyleTag({
    content: ".pg-card__media::before{background:#ff0000 !important}",
  });
  const png = await caption(card).screenshot();
  await probe.evaluate((el) => (el as Element).remove());
  return page.evaluate(async (base64) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const bitmap = await createImageBitmap(
      new Blob([bytes], { type: "image/png" }),
    );
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let red = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 200 && data[i + 1] < 100 && data[i + 2] < 100) red++;
    }
    return red / (data.length / 4);
  }, png.toString("base64"));
}

test("shows the six photos with their captions", async ({ page }) => {
  await openHome(page);
  await settle(page);

  for (const [i, photo] of PHOTOS.entries()) {
    const card = cards(page).nth(i);
    await expect(card.locator("img")).toHaveAttribute("alt", photo.alt);
    await expect(caption(card)).toContainText(photo.category);
    await expect(caption(card)).toContainText(photo.caption);
  }
  await expect(page.locator("#gallery h2")).toHaveText(
    "Workspace, projects & moments",
  );
  await expect(page.locator("#gallery")).toHaveAttribute(
    "aria-labelledby",
    "gallery-heading",
  );
  await expect(page.locator("#gallery-heading")).toBeVisible();
});

test("the filters narrow the grid", async ({ page }) => {
  await openHome(page);

  const filters = page.locator("#gallery button[aria-pressed]");
  await expect(filters).toHaveCount(4);
  for (const [label, count] of FILTERS) {
    await filters.getByText(label, { exact: true }).click();
    await expect(cards(page)).toHaveCount(count);
    await expect(
      page.locator("#gallery button[aria-pressed='true']"),
    ).toHaveText(label);
  }
});

test("the keyboard reaches a card, shows its caption and opens the viewer", async ({
  page,
}) => {
  await openHome(page);
  await settle(page);

  // Tab from the last filter to the first card.
  await page.locator("#gallery button[aria-pressed]").last().focus();
  await page.keyboard.press("Tab");
  const first = cards(page).first();
  await expect(first).toBeFocused();
  await expect(caption(first)).toHaveCSS("opacity", "1");
  // The ring is Tailwind's 2px ring with a 2px offset: a 4px outer shadow.
  const ring = await first.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring, "focus ring").toContain("0px 0px 0px 4px");
  // The focused card is flat, and its caption sits on a painted backing.
  expect(await first.evaluate((el) => getComputedStyle(el).transform)).toBe(
    "none",
  );
  expect(
    await backingReachesScreen(page, first),
    "caption backing over the photo",
  ).toBeGreaterThan(0.3);

  await page.keyboard.press("Enter");
  await expect(viewer(page)).toBeVisible();
  await expect(viewer(page)).toContainText(PHOTOS[0].caption);
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
});

test("hover lifts and turns the card when motion is allowed", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  await openHome(page);
  await settle(page);

  const card = cards(page).nth(1);
  const rest = await card.evaluate((el) => ({
    transform: getComputedStyle(el).transform,
    caption: getComputedStyle(el.querySelector(".pg-card__caption")!).opacity,
  }));
  expect(rest.transform).toBe("none");
  expect(rest.caption).toBe("0");

  await card.hover();
  // Wait for the 520ms transform to land: the matrix ends with the lift
  // translate3d(0, -0.5rem, 2rem).
  await expect
    .poll(() => card.evaluate((el) => getComputedStyle(el).transform))
    .toMatch(/-8, 32, 1\)$/);

  const lifted = await card.evaluate((el) => {
    const captionEl = el.querySelector(".pg-card__caption")!;
    const media = el.querySelector(".pg-card__media")!;
    const image = el.querySelector("img")!;
    const grid = el.parentElement!;
    return {
      transform: getComputedStyle(el).transform,
      perspective: getComputedStyle(grid).perspective,
      style: getComputedStyle(el).transformStyle,
      overflow: getComputedStyle(el).overflow,
      backface: getComputedStyle(media).backfaceVisibility,
      captionOpacity: getComputedStyle(captionEl).opacity,
      captionTransform: getComputedStyle(captionEl).transform,
      image: getComputedStyle(image).transform,
      shadow: getComputedStyle(el).boxShadow,
    };
  });
  expect(lifted.transform).toMatch(/^matrix3d\(/);
  expect(lifted.perspective).toBe("1600px");
  expect(lifted.style).toBe("preserve-3d");
  expect(lifted.overflow).toBe("visible");
  expect(lifted.backface).toBe("hidden");
  expect(lifted.captionOpacity).toBe("1");
  // The caption plane sits 1.25rem above the photo.
  expect(lifted.captionTransform).toMatch(/^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 20, 1\)$/);
  expect(lifted.image).toBe("matrix(1.05, 0, 0, 1.05, 0, 0)");
  // Hover shadow from globals.css (composed after the ring layers).
  expect(lifted.shadow).toContain("0px 4px 16px");

  // The glare is the last thing to settle (700ms); wait for it so the
  // hovered card is at rest.
  await expect
    .poll(() =>
      card.evaluate(
        (el) =>
          getComputedStyle(el.querySelector(".pg-card__media")!, "::after")
            .transform,
      ),
    )
    .toBe("matrix(1, 0, 0, 1, 0, 0)");
  expect(
    await backingReachesScreen(page, card),
    "caption backing over the photo",
  ).toBeGreaterThan(0.3);

  await context.close();
});

test("reduced motion leaves the card flat", async ({ page }) => {
  await openHome(page);
  await settle(page);

  const card = cards(page).nth(1);
  await card.hover();
  await page.waitForTimeout(300);
  const state = await card.evaluate((el) => ({
    motion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    transform: getComputedStyle(el).transform,
    animation: getComputedStyle(el).animationName,
    caption: getComputedStyle(el.querySelector(".pg-card__caption")!).opacity,
  }));

  expect(state.motion).toBe(true);
  expect(state.transform).toBe("none");
  expect(state.animation).toBe("none");
  // Hover still reveals the caption; only the movement is gone.
  expect(state.caption).toBe("1");
  expect(
    await backingReachesScreen(page, card),
    "caption backing over the photo",
  ).toBeGreaterThan(0.3);
});

test("a touch device shows every caption without hover", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  await openHome(page);
  await settle(page);

  const state = await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("#gallery .pg-card")];
    return {
      hover: matchMedia("(hover: hover)").matches,
      captions: all.map(
        (card) => getComputedStyle(card.querySelector(".pg-card__caption")!).opacity,
      ),
      transforms: all.map((card) => getComputedStyle(card).transform),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(state.hover).toBe(false);
  expect(state.captions).toEqual(Array(6).fill("1"));
  expect(state.transforms).toEqual(Array(6).fill("none"));
  expect(state.overflow).toBeLessThanOrEqual(0);
  expect(
    await backingReachesScreen(page, cards(page).nth(1)),
    "caption backing over the photo",
  ).toBeGreaterThan(0.3);

  await cards(page).first().tap();
  await expect(viewer(page)).toBeVisible();
  await context.close();
});

test("nothing overflows at every width", async ({ page }) => {
  await openHome(page);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
    await settle(page);
    const boxes = await page.evaluate(() => {
      const rects = [
        ...document.querySelectorAll<HTMLElement>("#gallery .pg-card"),
      ].map((el) => el.getBoundingClientRect());
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        left: Math.min(...rects.map((r) => r.left)),
        right: Math.max(...rects.map((r) => r.right)),
        cards: rects.length,
      };
    });

    expect(boxes.overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    expect(boxes.cards).toBe(6);
    expect(boxes.left, `cards inside the viewport at ${width}`).toBeGreaterThanOrEqual(0);
    expect(boxes.right, `cards inside the viewport at ${width}`).toBeLessThanOrEqual(width);
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the heading and the six photos are visible", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#gallery")).toBeVisible();
    await expect(page.locator("#gallery h2")).toHaveCSS("opacity", "1");
    await expect(cards(page)).toHaveCount(6);
    await expect(page.locator("#gallery img")).toHaveCount(6);
    for (const card of await cards(page).all()) {
      await expect(card).toHaveCSS("opacity", "1");
      await expect(card.locator("img")).toBeVisible();
    }
    // Nothing waits for a script to become visible.
    await expect(page.locator("#gallery [style*='opacity']")).toHaveCount(0);
    await expect(page.locator("#gallery [style*='transform']")).toHaveCount(0);
  });
});
