import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, fail, ok } from "@/lib/admin-api-server";
import { readBoundedJson } from "@/lib/http/bounded-body";
import { CodeProposalError, CodeProposalInputSchema } from "@/lib/agent/code-proposals";
import { createCodeProposalDraft } from "@/lib/agent/code-proposal-service";
import { localCodeWorkerConfig } from "@/lib/agent/local-code-worker";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  try {
    return ok({ ...localCodeWorkerConfig(), connected: "not_checked", delegatedAction: "ai_task.create_draft", autoApply: false });
  } catch {
    return fail("The local code model configuration is invalid.", ["unsupported_local_code_model"], 503);
  }
}

/** Explicit delegation on each request; neither model output nor chat grants authority. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  const rate = checkAdminRateLimit(`code-proposal:${guard.session.userId}`, 3, 60_000);
  if (!rate.allowed) return fail("Code proposal rate limit reached. Try again shortly.", ["rate_limited"], 429);

  const body = await readBoundedJson(req, 80_000);
  if (!body.ok) return fail("Invalid or oversized proposal request.", [body.code], body.status);
  const parsed = CodeProposalInputSchema.safeParse(body.value);
  if (!parsed.success) return fail("Invalid code proposal input. Supply only allowlisted files and explicit draft delegation.", ["invalid_code_proposal_input"], 422);

  try {
    if (!localCodeWorkerConfig().enabled) throw new CodeProposalError("local_code_worker_disabled", 503);
    const result = await createCodeProposalDraft({
      userId: guard.session.userId,
      request: parsed.data,
      signal: req.signal,
      reauthorize: async () => {
        const current = await requirePermission(req, "ai_tasks.create");
        if (current.denied || current.session.userId !== guard.session.userId) {
          throw new CodeProposalError("code_proposal_authorization_changed", 403);
        }
      },
    });
    return ok(result, "Review-only code proposal saved as an AI task draft. No code was applied or tested.", {}, result.replayed ? 200 : 201);
  } catch (error) {
    if (error instanceof CodeProposalError) {
      const messages: Record<string, string> = {
        local_code_worker_disabled: "Local code proposals are disabled. An operator must enable the worker and install a supported local Ollama model.",
        local_code_worker_busy: "The local code worker is busy. Retry the same request shortly.",
        local_model_unavailable: "The local model is unavailable. Install the configured model in Ollama; no cloud fallback was attempted.",
        local_model_request_failed: "The local model request failed or timed out. Check the local Ollama service; no cloud fallback was attempted.",
        invalid_model_proposal: "The model returned an invalid or out-of-scope proposal. No draft was saved.",
        code_proposal_request_conflict: "This request ID was already used with different input. Use a new request ID for revisions.",
        code_proposal_authorization_changed: "Your authorization changed during generation. No draft was saved.",
        code_proposal_cancelled: "Code proposal generation was cancelled.",
      };
      return fail(messages[error.code] || "Code proposal could not be created.", [error.code], error.status);
    }
    // Deliberately do not log source, prompts, feedback or upstream response bodies.
    return fail("Unable to save the code proposal and its audit record. Retry the same request ID.", ["code_proposal_persistence_failed"], 503);
  }
}
