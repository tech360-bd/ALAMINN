import { describe, expect, it } from "vitest";
import {
  AI_TASK_OBJECTIVE_MAX_LENGTH,
  AI_TASK_PROMPT_MAX_LENGTH,
  AI_TASK_PROJECT_MAX_LENGTH,
  APPROVED_AI_TASK_WORKFLOWS,
  parseAiTaskCreateInput,
  parseAiTaskPatchInput,
} from "@/lib/ai/task-input";
import { WORKFLOW_PROMPTS } from "@/lib/ai/workflow-executor";

const base = {
  workflow: "content-draft",
  objective: "Draft the November authority article",
  prompt: "Use the supplied brief only.",
};

describe("approved AI task workflows", () => {
  it("accepts every slug the two task UIs can submit", () => {
    const commandCenter = [
      "content-draft",
      "research-brief",
      "operations-audit",
      "pipeline-summary",
      "newsletter-draft",
      "partnership-brief",
    ];
    const adminAssistant = [
      "article-draft",
      "case-study-draft",
      "executive-summary",
      "proposal-draft",
      "seo-brief",
      "social-post",
      "university-research",
      "scholarship-guide",
      "sop-draft",
      "supervisor-outreach",
      "visa-checklist",
      "ielts-lesson",
      "practice-questions",
      "speaking-cue-card",
      "writing-feedback",
      "vocabulary-pack",
    ];
    const systemOwned = ["research-proposal-draft"];
    for (const slug of [...commandCenter, ...adminAssistant, ...systemOwned]) {
      expect(APPROVED_AI_TASK_WORKFLOWS.has(slug), slug).toBe(true);
    }
    expect(APPROVED_AI_TASK_WORKFLOWS.size).toBe(62);
  });

  it("keeps every Admin AI Assistant slug backed by a workflow prompt", async () => {
    const source = await import("node:fs").then((fs) => fs.readFileSync("src/app/admin/ai-assistant/page.tsx", "utf8"));
    const workflowsBlock = source.slice(source.indexOf("const WORKFLOWS = ["), source.indexOf("];", source.indexOf("const WORKFLOWS = [")));
    const slugs = [...workflowsBlock.matchAll(/\{ value: "([a-z0-9-]+)", label:/g)].map((match) => match[1]);
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      expect(APPROVED_AI_TASK_WORKFLOWS.has(slug), slug).toBe(true);
      expect(WORKFLOW_PROMPTS[slug], slug).toBeTypeOf("string");
    }
  });

  it("rejects a slug outside the catalog", () => {
    for (const workflow of ["", "   ", "not-a-workflow", "Content-Draft", "content draft", 42, null, undefined]) {
      const result = parseAiTaskCreateInput({ ...base, workflow });
      expect(result.ok, String(workflow)).toBe(false);
      if (!result.ok) {
        expect(result.errors).toContain(workflow === "" || workflow === "   " || workflow === null || workflow === undefined
          ? "workflow_required"
          : "workflow_invalid");
      }
    }
  });
});

describe("parseAiTaskCreateInput", () => {
  it("trims text and applies the documented defaults", () => {
    const result = parseAiTaskCreateInput({
      workflow: "  content-draft  ",
      objective: "  Draft the November authority article  ",
      prompt: "  Use the supplied brief only.  ",
      project: "   ",
      sensitivity: "top-secret",
      outputFormat: "pdf",
      deadline: "",
    });
    expect(result).toEqual({
      ok: true,
      value: {
        workflow: "content-draft",
        objective: "Draft the November authority article",
        prompt: "Use the supplied brief only.",
        project: null,
        sensitivity: "internal",
        outputFormat: "markdown",
        approvalRequired: true,
        deadline: null,
        executeNow: true,
        preferredProvider: "auto",
        preferredModel: undefined,
        tier: "flagship",
      },
    });
  });

  it("keeps valid optional fields", () => {
    const result = parseAiTaskCreateInput({
      ...base,
      project: "  Q4 authority  ",
      sensitivity: "confidential",
      outputFormat: "plain-text",
      deadline: "2026-12-31T00:00:00.000Z",
      executeNow: false,
      preferredProvider: "groq",
      preferredModel: "test-model",
      tier: "fast",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        project: "Q4 authority",
        sensitivity: "confidential",
        outputFormat: "plain-text",
        deadline: new Date("2026-12-31T00:00:00.000Z"),
        executeNow: false,
        preferredProvider: "groq",
        preferredModel: "test-model",
        tier: "fast",
      });
    }
  });

  it("only lets an explicit false drop the approval gate or defer execution", () => {
    for (const approvalRequired of [undefined, null, true, "false", 0, "", "no"]) {
      const result = parseAiTaskCreateInput({ ...base, approvalRequired });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.approvalRequired, JSON.stringify(approvalRequired)).toBe(true);
    }
    expect(parseAiTaskCreateInput({ ...base, approvalRequired: false })).toMatchObject({ ok: true, value: { approvalRequired: false } });

    expect(parseAiTaskCreateInput({ ...base, executeNow: false })).toMatchObject({ ok: true, value: { executeNow: false } });
    expect(parseAiTaskCreateInput({ ...base, draftOnly: true })).toMatchObject({ ok: true, value: { executeNow: false } });
    expect(parseAiTaskCreateInput({ ...base, executeNow: true, draftOnly: true })).toMatchObject({ ok: true, value: { executeNow: false } });
  });

  it("bounds the objective to the MySQL column width", () => {
    const exact = "o".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH);
    expect(parseAiTaskCreateInput({ ...base, objective: exact })).toMatchObject({ ok: true, value: { objective: exact } });

    const tooLong = "o".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH + 1);
    expect(parseAiTaskCreateInput({ ...base, objective: tooLong })).toEqual({ ok: false, errors: ["objective_too_long"] });

    // A surrogate pair counts as two UTF-16 units, so emoji cannot smuggle past the limit.
    expect(parseAiTaskCreateInput({ ...base, objective: "🙂".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH) })).toEqual({ ok: false, errors: ["objective_too_long"] });
  });

  it("bounds the prompt and reports the objective length only once when the prompt defaults to it", () => {
    const exact = "p".repeat(AI_TASK_PROMPT_MAX_LENGTH);
    expect(parseAiTaskCreateInput({ ...base, prompt: exact })).toMatchObject({ ok: true });
    expect(parseAiTaskCreateInput({ ...base, prompt: `${exact}p` })).toEqual({ ok: false, errors: ["prompt_too_long"] });

    const longObjective = "o".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH + 1);
    expect(parseAiTaskCreateInput({ workflow: base.workflow, objective: longObjective }, { promptFallsBackToObjective: true }))
      .toEqual({ ok: false, errors: ["objective_too_long"] });
  });

  it("requires the prompt unless the caller opts into the objective fallback", () => {
    expect(parseAiTaskCreateInput({ workflow: base.workflow, objective: base.objective }))
      .toEqual({ ok: false, errors: ["prompt_required"] });
    expect(parseAiTaskCreateInput({ workflow: base.workflow, objective: base.objective }, { promptFallsBackToObjective: true }))
      .toMatchObject({ ok: true, value: { prompt: base.objective } });
    expect(parseAiTaskCreateInput({ ...base, prompt: "   " })).toEqual({ ok: false, errors: ["prompt_required"] });
    expect(parseAiTaskCreateInput({ ...base, prompt: { text: "x" } })).toEqual({ ok: false, errors: ["prompt_invalid"] });
  });

  it("reports every missing or mistyped required field at once", () => {
    expect(parseAiTaskCreateInput({})).toEqual({ ok: false, errors: ["workflow_required", "objective_required", "prompt_required"] });
    expect(parseAiTaskCreateInput({ workflow: 7, objective: 7, prompt: 7 }))
      .toEqual({ ok: false, errors: ["workflow_invalid", "objective_invalid", "prompt_invalid"] });
    expect(parseAiTaskCreateInput([])).toEqual({ ok: false, errors: ["workflow_required", "objective_required", "prompt_required"] });
    expect(parseAiTaskCreateInput(null)).toEqual({ ok: false, errors: ["workflow_required", "objective_required", "prompt_required"] });
  });

  it("rejects a project or deadline that cannot be stored", () => {
    expect(parseAiTaskCreateInput({ ...base, project: "p".repeat(AI_TASK_PROJECT_MAX_LENGTH + 1) }))
      .toEqual({ ok: false, errors: ["project_too_long"] });
    expect(parseAiTaskCreateInput({ ...base, project: 12 })).toEqual({ ok: false, errors: ["project_invalid"] });
    for (const deadline of ["not-a-date", "2026-13-45", {}, Number.NaN]) {
      expect(parseAiTaskCreateInput({ ...base, deadline }), String(deadline)).toEqual({ ok: false, errors: ["deadline_invalid"] });
    }
  });
});

describe("parseAiTaskPatchInput", () => {
  it("leaves absent fields unchanged", () => {
    expect(parseAiTaskPatchInput({ status: "draft" })).toEqual({ ok: true, objective: undefined, prompt: undefined });
  });

  it("trims and returns fields that fit", () => {
    expect(parseAiTaskPatchInput({ objective: "  Short objective  ", prompt: "  Brief  " }))
      .toEqual({ ok: true, objective: "Short objective", prompt: "Brief" });
  });

  it("rejects fields that are empty, mistyped or too long", () => {
    expect(parseAiTaskPatchInput({ objective: "   " })).toEqual({ ok: false, errors: ["objective_required"] });
    expect(parseAiTaskPatchInput({ objective: null })).toEqual({ ok: false, errors: ["objective_invalid"] });
    expect(parseAiTaskPatchInput({ objective: 5 })).toEqual({ ok: false, errors: ["objective_invalid"] });
    expect(parseAiTaskPatchInput({ objective: "o".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH + 1) }))
      .toEqual({ ok: false, errors: ["objective_too_long"] });
    expect(parseAiTaskPatchInput({ prompt: "" })).toEqual({ ok: false, errors: ["prompt_required"] });
    expect(parseAiTaskPatchInput({ prompt: 5 })).toEqual({ ok: false, errors: ["prompt_invalid"] });
    expect(parseAiTaskPatchInput({ prompt: "p".repeat(AI_TASK_PROMPT_MAX_LENGTH + 1) }))
      .toEqual({ ok: false, errors: ["prompt_too_long"] });
    expect(parseAiTaskPatchInput({ objective: "o".repeat(AI_TASK_OBJECTIVE_MAX_LENGTH + 1), prompt: 5 }))
      .toEqual({ ok: false, errors: ["objective_too_long", "prompt_invalid"] });
  });
});
