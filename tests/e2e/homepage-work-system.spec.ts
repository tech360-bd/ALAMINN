import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Block 4 — Work System. The public homepage needs no credentials, so these
 * tests run against any instance. Each project runs them at its own viewport
 * and the layout test adds the other widths, which covers desktop, tablet
 * and mobile in one suite.
 */

const STAGES = [
  {
    id: "understand",
    title: "Understand",
    objective: "Capture the real context and ambition.",
    output: "Context brief",
    decision: "Scope confirmed",
    role: "Lead + Sponsor",
    checkpoint: "Brief signed off",
  },
  {
    id: "diagnose",
    title: "Diagnose",
    objective: "Identify bottlenecks and root causes.",
    output: "Diagnosis map",
    decision: "Priorities set",
    role: "Operations Lead",
    checkpoint: "Diagnosis reviewed",
  },
  {
    id: "structure",
    title: "Structure",
    objective: "Design the operating system.",
    output: "System blueprint",
    decision: "Architecture approved",
    role: "Architect",
    checkpoint: "Blueprint approved",
  },
  {
    id: "build",
    title: "Build",
    objective: "Build workflows, CRM and automation.",
    output: "Working system",
    decision: "Build validated",
    role: "Delivery Lead",
    checkpoint: "UAT passed",
  },
  {
    id: "execute",
    title: "Execute",
    objective: "Roll out with the team.",
    output: "Live operations",
    decision: "Go-live approved",
    role: "Team Lead",
    checkpoint: "Go-live signed",
  },
  {
    id: "measure",
    title: "Measure",
    objective: "Track leading and lagging metrics.",
    output: "Dashboard",
    decision: "Metrics ratified",
    role: "Analyst",
    checkpoint: "Dashboard live",
  },
  {
    id: "improve",
    title: "Improve",
    objective: "Refine based on evidence.",
    output: "Improvement log",
    decision: "Changes approved",
    role: "Continuous Improvement",
    checkpoint: "Review held",
  },
  {
    id: "scale",
    title: "Scale",
    objective: "Expand what works.",
    output: "Scale plan",
    decision: "Scale authorised",
    role: "Growth Lead",
    checkpoint: "Scale kicked off",
  },
];

const WIDTHS = [360, 390, 768, 820, 1024, 1440];

const nodes = (page: Page) => page.locator("#work-system .ws-node");
const openPanel = (page: Page) =>
  page.locator("#work-system .ws-panel:visible");

async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.locator("#work-system")).toBeVisible();
  // The server HTML leaves all eight panels open; one visible panel means
  // the page's client code is live.
  await expect(openPanel(page)).toHaveCount(1);
}

/** Bring a stage into the middle of the viewport, clear of the fixed header. */
async function centre(locator: Locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

test("lists the eight stages and opens the first one", async ({ page }) => {
  await openHome(page);

  await expect(nodes(page)).toHaveCount(8);
  for (const [i, stage] of STAGES.entries()) {
    const node = nodes(page).nth(i);
    await expect(node.locator(".ws-node__title")).toHaveText(stage.title);
    await expect(node.locator(".ws-node__output")).toHaveText(stage.output);
  }

  const panel = openPanel(page);
  await expect(panel.locator("h3")).toHaveText("Understand");
  await expect(panel).toContainText("Stage 01 / 08");
  await expect(nodes(page).nth(0)).toHaveAttribute("aria-expanded", "true");
});

test("every stage opens with its objective, output, decision, role and checkpoint", async ({
  page,
}) => {
  await openHome(page);

  for (const [i, stage] of STAGES.entries()) {
    const node = nodes(page).nth(i);
    await centre(node);
    await node.click();

    const panel = openPanel(page);
    await expect(panel).toHaveCount(1);
    await expect(panel.locator("h3")).toHaveText(stage.title);
    await expect(panel).toContainText(`Stage 0${i + 1} / 08`);
    for (const text of [
      stage.objective,
      stage.output,
      stage.decision,
      stage.role,
      `Checkpoint: ${stage.checkpoint}`,
    ]) {
      await expect(panel).toContainText(text);
    }
    await expect(node).toHaveAttribute("aria-expanded", "true");
    await expect(node).toHaveAttribute("aria-controls", `ws-panel-${stage.id}`);
    // The stages before it are shown as passed.
    await expect(page.locator("#work-system .ws-node.is-done")).toHaveCount(i);
  }
});

test("the keyboard walks the path and shows a focus ring", async ({ page }) => {
  await openHome(page);

  const first = nodes(page).nth(0);
  await centre(first);
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await expect(nodes(page).nth(1)).toBeFocused();
  await expect(openPanel(page).locator("h3")).toHaveText("Diagnose");
  await expect
    .poll(() =>
      page.evaluate(
        () => getComputedStyle(document.activeElement!).outlineStyle,
      ),
    )
    .toBe("solid");

  await page.keyboard.press("ArrowDown");
  await expect(nodes(page).nth(2)).toBeFocused();
  await expect(openPanel(page).locator("h3")).toHaveText("Structure");

  await page.keyboard.press("ArrowLeft");
  await expect(nodes(page).nth(1)).toBeFocused();
  await expect(openPanel(page).locator("h3")).toHaveText("Diagnose");

  await page.keyboard.press("End");
  await expect(nodes(page).nth(7)).toBeFocused();
  await expect(openPanel(page).locator("h3")).toHaveText("Scale");

  // The path has ends: it stops at the last and at the first stage.
  await page.keyboard.press("ArrowRight");
  await expect(nodes(page).nth(7)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(nodes(page).nth(0)).toBeFocused();
  await expect(openPanel(page).locator("h3")).toHaveText("Understand");
  await page.keyboard.press("ArrowLeft");
  await expect(nodes(page).nth(0)).toBeFocused();
});

test("the open panel sits with its stage and nothing overflows at every width", async ({
  page,
}) => {
  await openHome(page);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
    const node = nodes(page).nth(4);
    await centre(node);
    await node.click();
    await expect(openPanel(page).locator("h3")).toHaveText("Execute");

    const boxes = await page.evaluate(() => {
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      const section = document.getElementById("work-system")!;
      const visible = [
        ...section.querySelectorAll<HTMLElement>(".ws-panel"),
      ].filter((el) => el.offsetParent !== null);
      return {
        nodes: [...section.querySelectorAll(".ws-node")].map(rect),
        panel: rect(visible[0]),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });

    expect(boxes.overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    for (const box of boxes.nodes) {
      expect(
        box.left,
        `node inside the viewport at ${width}`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        box.right,
        `node inside the viewport at ${width}`,
      ).toBeLessThanOrEqual(width);
    }

    const open = boxes.nodes[4];
    if (width < 768) {
      // Stacked: the panel is between its stage and the next one.
      expect(
        boxes.panel.top,
        `panel after its stage at ${width}`,
      ).toBeGreaterThanOrEqual(open.bottom - 1);
      expect(
        boxes.panel.bottom,
        `panel before the next stage at ${width}`,
      ).toBeLessThanOrEqual(boxes.nodes[5].top + 1);
    } else {
      // Grid: the panel is below the stages.
      const lowest = Math.max(...boxes.nodes.map((box) => box.bottom));
      expect(
        boxes.panel.top,
        `panel below the stages at ${width}`,
      ).toBeGreaterThanOrEqual(lowest - 1);
    }
  }
});

test("reduced motion leaves the open stage flat", async ({ page }) => {
  await openHome(page);

  const state = await page.evaluate(() => {
    const section = document.getElementById("work-system")!;
    const active = section.querySelector<HTMLElement>(".ws-node.is-active")!;
    const field = section.querySelector<HTMLElement>(
      ".ws-panel.is-active .ws-field",
    )!;
    return {
      motion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      card: getComputedStyle(active.querySelector(".ws-node__card")!).transform,
      badge: getComputedStyle(active.querySelector(".ws-node__badge")!)
        .transform,
      fieldAnimation: getComputedStyle(field).animationName,
    };
  });

  expect(state.motion).toBe(true);
  expect(state.card).toBe("none");
  expect(state.badge).toBe("none");
  expect(state.fieldAnimation).toBe("none");
  await expect(openPanel(page)).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("every stage and its panel are readable", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#work-system")).toBeVisible();

    await expect(nodes(page)).toHaveCount(8);
    await expect(page.locator("#work-system .ws-panel")).toHaveCount(8);
    for (const [i, stage] of STAGES.entries()) {
      const panel = page.locator(`#work-system .ws-panel`).nth(i);
      await expect(panel).toBeVisible();
      await expect(panel.locator("h3")).toHaveText(stage.title);
      await expect(panel).toContainText(stage.objective);
      await expect(panel).toContainText(stage.output);
      await expect(panel).toContainText(stage.decision);
      await expect(panel).toContainText(stage.role);
      await expect(panel).toContainText(`Checkpoint: ${stage.checkpoint}`);
    }
    // Nothing claims a state it cannot have without JavaScript.
    await expect(
      page.locator("#work-system .ws-node[aria-expanded]"),
    ).toHaveCount(0);
    await expect(page.locator("#work-system .ws-panel[hidden]")).toHaveCount(0);
  });
});
