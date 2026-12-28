import { pinnedHttpRequest } from "@/lib/security/ssrf";
import {
  CODE_PROPOSAL_SYSTEM_PROMPT,
  CodeProposalError,
  validateModelProposal,
  type CodeProposalInput,
} from "./code-proposals";

// Deliberately separate from the general provider router: never fall back to cloud.
// No browser/client URL, provider, credential, model or tool selection is accepted.
const LOCAL_MODELS = ["qwen2.5-coder:0.5b", "qwen2.5-coder:1.5b", "qwen2.5-coder:3b"] as const;
let active = false;

export function localCodeWorkerConfig() {
  const model = process.env.AGENT_CODE_MODEL || "qwen2.5-coder:1.5b";
  if (!(LOCAL_MODELS as readonly string[]).includes(model)) {
    throw new CodeProposalError("unsupported_local_code_model", 503);
  }
  return { enabled: process.env.AGENT_CODE_PROPOSALS_ENABLED === "true", model };
}

/** Single request per Node process; not a distributed queue, code runner, or OS sandbox. */
export async function generateLocalCodeProposal(input: CodeProposalInput, signal?: AbortSignal) {
  const config = localCodeWorkerConfig();
  if (!config.enabled) throw new CodeProposalError("local_code_worker_disabled", 503);
  if (active) throw new CodeProposalError("local_code_worker_busy", 429);
  if (signal?.aborted) throw new CodeProposalError("code_proposal_cancelled", 499);
  active = true;
  try {
    const response = await pinnedHttpRequest("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: "json",
        keep_alive: 0,
        options: { temperature: 0.1, num_ctx: 8_192, num_predict: 3_072, num_thread: 2 },
        messages: [
          { role: "system", content: CODE_PROPOSAL_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify({ objective: input.objective, files: input.files, feedback: input.feedback }) },
        ],
      }),
      timeoutMs: 120_000,
      maxResponseBytes: 64_000,
      requireHttps: false,
      allowLocalService: true,
      rejectRedirects: true,
      discardNon2xxBody: true,
      ...(signal ? { signal } : {}),
    });
    if (response.status !== 200) throw new CodeProposalError("local_model_unavailable", 502);
    let raw: unknown;
    try {
      const body = JSON.parse(response.body.toString("utf8"));
      if (body.done !== true || typeof body.message?.content !== "string") throw new Error("Incomplete response");
      raw = JSON.parse(body.message.content);
    } catch {
      throw new CodeProposalError("invalid_model_proposal", 502);
    }
    return validateModelProposal(raw, input, config.model);
  } catch (error) {
    if (error instanceof CodeProposalError) throw error;
    if (signal?.aborted) throw new CodeProposalError("code_proposal_cancelled", 499);
    // Never return upstream bodies or snippets of private source to error logs/clients.
    throw new CodeProposalError("local_model_request_failed", 502);
  } finally {
    active = false;
  }
}
