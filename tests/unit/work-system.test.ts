import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WorkSystem } from "@/components/site/sections/work-system";
import { WORK_STAGES } from "@/lib/site-data";

const SOURCE = "src/components/site/sections/work-system.tsx";

/** Block and line comments are not published text. */
function published(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

describe("WorkSystem", () => {
  // The server HTML is what a visitor without JavaScript reads.
  const html = renderToStaticMarkup(createElement(WorkSystem));

  it("has the eight stages of the work system", () => {
    expect(WORK_STAGES).toHaveLength(8);
    expect(html.match(/class="ws-node /g)).toHaveLength(8);
  });

  it("renders a panel for every stage", () => {
    for (const stage of WORK_STAGES) {
      expect(html).toContain(`id="ws-panel-${stage.id}"`);
      expect(html).toContain(`id="ws-stage-${stage.id}"`);
    }
    expect(html.match(/<article/g)).toHaveLength(8);
  });

  it("keeps every stage's content", () => {
    for (const [i, stage] of WORK_STAGES.entries()) {
      for (const text of [
        stage.title,
        stage.objective,
        stage.output,
        stage.decision,
        stage.role,
        stage.checkpoint,
      ]) {
        expect(html).toContain(text);
      }
      expect(html).toContain(`Stage 0${i + 1} / 08`);
    }
    for (const label of [
      "Objective",
      "Output",
      "Decision",
      "Responsible role",
      "Checkpoint:",
    ]) {
      expect(html.split(label).length - 1).toBeGreaterThanOrEqual(8);
    }
  });

  it("leaves every panel open and every control plain in the server HTML", () => {
    // With JavaScript the seven closed panels get `hidden` after hydration.
    expect(html).not.toMatch(/<article[^>]*\shidden/);
    expect(html).not.toMatch(/aria-expanded/);
    expect(html).not.toMatch(/aria-controls/);
  });

  it("opens the first stage", () => {
    expect(html).toMatch(/class="ws-node [^"]*is-active/);
    expect(html).toMatch(/class="ws-panel [^"]*is-active/);
  });

  it("renders without a client-side animation library", () => {
    const source = published(readFileSync(SOURCE, "utf8"));
    expect(source).not.toMatch(/framer-motion/);
    expect(source).not.toMatch(/AnimatePresence/);
    expect(source).not.toMatch(/whileInView/);
  });

  it("walks the path with the arrow, Home and End keys", () => {
    const source = published(readFileSync(SOURCE, "utf8"));
    for (const key of [
      "ArrowRight",
      "ArrowDown",
      "ArrowLeft",
      "ArrowUp",
      "Home",
      "End",
    ]) {
      expect(source).toContain(key);
    }
  });
});
