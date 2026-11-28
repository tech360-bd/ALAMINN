import type { AgentCapabilityId } from "./capabilities";

/** Curated provider-backed draft workflows available inside the canonical Agent. */
export const CANONICAL_AGENT_WORKFLOWS = [
  { id: "executive-summary", label: "Executive summary", capability: "general" },
  { id: "risk-review", label: "Risk review draft", capability: "general" },
  { id: "executive-linkedin-post", label: "LinkedIn post draft", capability: "maya" },
  { id: "newsletter-draft", label: "Newsletter draft", capability: "maya" },
  { id: "speaking-notes", label: "Speaking notes draft", capability: "maya" },
  { id: "media-response", label: "Media response draft", capability: "maya" },
  { id: "presentation-outline", label: "Presentation outline", capability: "maya" },
  { id: "case-study-draft", label: "Case study draft", capability: "maya" },
  { id: "ielts-lesson", label: "IELTS lesson plan", capability: "jara" },
  { id: "practice-questions", label: "Practice questions", capability: "jara" },
  { id: "speaking-cue-card", label: "Speaking cue card", capability: "jara" },
  { id: "writing-feedback", label: "Writing feedback rubric", capability: "jara" },
  { id: "vocabulary-pack", label: "Academic vocabulary pack", capability: "jara" },
  { id: "sop-draft", label: "Statement of Purpose draft", capability: "jara" },
] as const satisfies ReadonlyArray<{ id: string; label: string; capability: AgentCapabilityId }>;

export type CanonicalAgentWorkflowId = (typeof CANONICAL_AGENT_WORKFLOWS)[number]["id"];

export function isCanonicalAgentWorkflow(
  workflow: unknown,
  capability: AgentCapabilityId,
): workflow is CanonicalAgentWorkflowId {
  return CANONICAL_AGENT_WORKFLOWS.some((entry) => entry.id === workflow && entry.capability === capability);
}

export function getCanonicalAgentWorkflows(capability: AgentCapabilityId) {
  return CANONICAL_AGENT_WORKFLOWS.filter((workflow) => workflow.capability === capability);
}
