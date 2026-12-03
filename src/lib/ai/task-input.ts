/**
 * Shared input contract for user-supplied AI task fields.
 * ======================================================
 * `AiTask.workflow`, `AiTask.project` and `AiTask.objective` are `VarChar(500)`
 * on MySQL (`prisma/schema.mysql.prisma`). An unbounded value therefore fails at
 * the driver with an opaque 503 on MySQL while SQLite accepts it, so every
 * entrypoint that writes these columns validates through this module and answers
 * with a stable error code instead.
 *
 * Lengths are counted in UTF-16 code units, which is never smaller than the
 * number of characters MySQL counts, so an accepted value always fits the column.
 */

/** `AiTask.objective` column width on MySQL. */
export const AI_TASK_OBJECTIVE_MAX_LENGTH = 500;
/** `AiTask.project` column width on MySQL. */
export const AI_TASK_PROJECT_MAX_LENGTH = 500;
/** Workflow slugs are short identifiers; the longest approved slug is far below this. */
export const AI_TASK_WORKFLOW_MAX_LENGTH = 80;
/** `AiTask.prompt` is a `LongText`, but a brief beyond this is never useful to the provider. */
export const AI_TASK_PROMPT_MAX_LENGTH = 16_000;

/** Slugs offered by the Command Center dropdown and spec §38. */
const COMMAND_CENTER_WORKFLOWS = [
  // Quick-create workflows (command center dropdown)
  "content-draft",
  "research-brief",
  "operations-audit",
  "pipeline-summary",
  "newsletter-draft",
  "partnership-brief",
  // Authority / social
  "executive-linkedin-post",
  "facebook-authority-post",
  "professional-x-post",
  "social-thread",
  "social-content-calendar",
  "content-repurposing",
  "video-script",
  "professional-follow-up",
  // Editorial / content
  "article-research-brief",
  "seo-article-draft",
  "case-study-draft",
  "executive-biography",
  "website-content-update",
  "media-response",
  "content-calendar",
  // Business / strategy
  "partnership-proposal",
  "university-research-brief",
  "bangladesh-market-brief",
  "sales-process-review",
  "crm-requirements-draft",
  "presentation-outline",
  "speaking-notes",
  "meeting-preparation",
  "meeting-summary",
  "monthly-authority-report",
  "competitor-research",
  "market-analysis",
  "proposal-section",
  "project-brief",
  "stakeholder-update",
  "data-summary",
  "feedback-synthesis",
  "workflow-diagram",
  "metric-dashboard-spec",
  "onboarding-guide",
  "email-draft",
  // Resources / governance
  "resource-checklist",
  "resource-checklist-generator",
  "risk-review",
  "brand-consistency-audit",
] as const;

/**
 * Slugs offered by the Admin AI Assistant page (`/admin/ai-assistant`) and the
 * system-owned Higher Study drafting routes. Every one has a prompt in
 * `WORKFLOW_PROMPTS` (`src/lib/ai/workflow-executor.ts`).
 */
const ADMIN_ASSISTANT_WORKFLOWS = [
  "article-draft",
  "executive-summary",
  "proposal-draft",
  "research-proposal-draft",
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
] as const;

/** Workflow slugs an API caller may file. */
export const APPROVED_AI_TASK_WORKFLOWS: ReadonlySet<string> = new Set([
  ...COMMAND_CENTER_WORKFLOWS,
  ...ADMIN_ASSISTANT_WORKFLOWS,
]);

export const VALID_AI_TASK_SENSITIVITIES: ReadonlySet<string> = new Set([
  "public",
  "internal",
  "confidential",
  "low",
  "medium",
  "high",
]);

export const VALID_AI_TASK_OUTPUT_FORMATS: ReadonlySet<string> = new Set([
  "markdown",
  "html",
  "json",
  "plain-text",
]);

export type AiTaskCreateError =
  | "workflow_required"
  | "workflow_invalid"
  | "objective_required"
  | "objective_invalid"
  | "objective_too_long"
  | "prompt_required"
  | "prompt_invalid"
  | "prompt_too_long"
  | "project_invalid"
  | "project_too_long"
  | "deadline_invalid";

export type AiTaskPatchError =
  | "objective_required"
  | "objective_invalid"
  | "objective_too_long"
  | "prompt_required"
  | "prompt_invalid"
  | "prompt_too_long";

export interface AiTaskCreateInput {
  workflow: string;
  objective: string;
  prompt: string;
  project: string | null;
  sensitivity: string;
  outputFormat: string;
  /** Only an explicit `false` may drop the human approval gate. */
  approvalRequired: boolean;
  deadline: Date | null;
  executeNow: boolean;
  preferredProvider: string;
  preferredModel: string | undefined;
  tier: string;
}

export type AiTaskCreateResult =
  | { ok: true; value: AiTaskCreateInput }
  | { ok: false; errors: AiTaskCreateError[] };

export type AiTaskPatchResult =
  | { ok: true; objective?: string; prompt?: string }
  | { ok: false; errors: AiTaskPatchError[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string | null {
  return typeof value === "string" ? value.trim() : null;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Validate a task creation body.
 *
 * `promptFallsBackToObjective` mirrors the public Command Center contract, where
 * the prompt is optional and defaults to the objective. Admin callers must send
 * both fields.
 */
export function parseAiTaskCreateInput(
  body: unknown,
  options: { promptFallsBackToObjective?: boolean } = {},
): AiTaskCreateResult {
  if (!isRecord(body)) {
    return { ok: false, errors: ["workflow_required", "objective_required", "prompt_required"] };
  }

  const errors: AiTaskCreateError[] = [];

  const workflow = readText(body.workflow);
  if (workflow === null) {
    errors.push(isBlank(body.workflow) ? "workflow_required" : "workflow_invalid");
  } else if (workflow.length === 0) {
    errors.push("workflow_required");
  } else if (workflow.length > AI_TASK_WORKFLOW_MAX_LENGTH || !APPROVED_AI_TASK_WORKFLOWS.has(workflow)) {
    errors.push("workflow_invalid");
  }

  const objective = readText(body.objective);
  if (objective === null) {
    errors.push(isBlank(body.objective) ? "objective_required" : "objective_invalid");
  } else if (objective.length === 0) {
    errors.push("objective_required");
  } else if (objective.length > AI_TASK_OBJECTIVE_MAX_LENGTH) {
    errors.push("objective_too_long");
  }

  let prompt: string | null = null;
  let promptFromObjective = false;
  if (isBlank(body.prompt)) {
    if (options.promptFallsBackToObjective) {
      // The prompt defaults to the objective; when that is unusable, its error is the root cause.
      prompt = objective !== null && objective.length > 0 ? objective : null;
      promptFromObjective = true;
    } else {
      prompt = "";
    }
  } else if (typeof body.prompt === "string") {
    prompt = body.prompt.trim();
  } else {
    errors.push("prompt_invalid");
  }
  if (prompt !== null) {
    if (prompt.length === 0) {
      errors.push("prompt_required");
    } else if (prompt.length > AI_TASK_PROMPT_MAX_LENGTH && !promptFromObjective) {
      errors.push("prompt_too_long");
    }
  }

  let project: string | null = null;
  if (!isBlank(body.project)) {
    if (typeof body.project !== "string") {
      errors.push("project_invalid");
    } else {
      const trimmed = body.project.trim();
      if (trimmed.length > AI_TASK_PROJECT_MAX_LENGTH) {
        errors.push("project_too_long");
      } else if (trimmed.length > 0) {
        project = trimmed;
      }
    }
  }

  let deadline: Date | null = null;
  if (!isBlank(body.deadline)) {
    const parsed = typeof body.deadline === "string" || typeof body.deadline === "number"
      ? new Date(body.deadline)
      : new Date(Number.NaN);
    if (Number.isNaN(parsed.getTime())) {
      errors.push("deadline_invalid");
    } else {
      deadline = parsed;
    }
  }

  if (errors.length > 0 || workflow === null || objective === null || prompt === null) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      workflow,
      objective,
      prompt,
      project,
      // An unrecognised label falls back to the safe default rather than being stored verbatim.
      sensitivity: typeof body.sensitivity === "string" && VALID_AI_TASK_SENSITIVITIES.has(body.sensitivity)
        ? body.sensitivity
        : "internal",
      outputFormat: typeof body.outputFormat === "string" && VALID_AI_TASK_OUTPUT_FORMATS.has(body.outputFormat)
        ? body.outputFormat
        : "markdown",
      approvalRequired: body.approvalRequired !== false,
      deadline,
      executeNow: body.executeNow !== false && body.draftOnly !== true,
      preferredProvider: readText(body.preferredProvider) || "auto",
      preferredModel: readText(body.preferredModel) || undefined,
      tier: readText(body.tier) || "flagship",
    },
  };
}

/**
 * Validate the optional `objective` / `prompt` fields of a task update. A field
 * that is absent stays unchanged; a field that is present must be a non-empty
 * string that fits its column.
 */
export function parseAiTaskPatchInput(body: Record<string, unknown>): AiTaskPatchResult {
  const errors: AiTaskPatchError[] = [];
  let objective: string | undefined;
  let prompt: string | undefined;

  if (body.objective !== undefined) {
    if (typeof body.objective !== "string") {
      errors.push("objective_invalid");
    } else {
      const trimmed = body.objective.trim();
      if (trimmed.length === 0) {
        errors.push("objective_required");
      } else if (trimmed.length > AI_TASK_OBJECTIVE_MAX_LENGTH) {
        errors.push("objective_too_long");
      } else {
        objective = trimmed;
      }
    }
  }

  if (body.prompt !== undefined) {
    if (typeof body.prompt !== "string") {
      errors.push("prompt_invalid");
    } else {
      const trimmed = body.prompt.trim();
      if (trimmed.length === 0) {
        errors.push("prompt_required");
      } else if (trimmed.length > AI_TASK_PROMPT_MAX_LENGTH) {
        errors.push("prompt_too_long");
      } else {
        prompt = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, objective, prompt };
}
