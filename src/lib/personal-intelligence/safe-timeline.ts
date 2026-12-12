/**
 * Safe Agent Execution Timeline Builder (P6)
 * ==========================================
 * Replaces raw/hidden model Chain-of-Thought exposure with an auditable,
 * operator-safe Execution Timeline that records:
 *  - Requested task summary
 *  - Canonical Agent identity
 *  - Tool / module selected
 *  - Sanitized tool input summary
 *  - Verified HTTPS / internal source references
 *  - Execution status (`succeeded` | `fallback` | `blocked` | `awaiting_approval` | `failed`)
 *  - Duration (ms)
 *  - Safe output summary
 *  - Error details (when applicable)
 *  - Approval requirement flag
 *
 * NEVER includes private model `<think>` or `reasoning_content` tokens.
 */

export interface SafeExecutionStep {
  id: string;
  requestedTask: string;
  agentIdentity: string;
  toolSelected: string;
  toolInputSummary: string;
  sourceReferences: Array<{ label: string; ref: string }>;
  executionStatus: "succeeded" | "fallback" | "blocked" | "awaiting_approval" | "failed";
  durationMs: number;
  outputSummary: string;
  errorDetails: string | null;
  approvalRequired: boolean;
}

export function summarizePromptSafely(prompt: string, maxLen = 140): string {
  const clean = prompt.replace(/\s+/g, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}
