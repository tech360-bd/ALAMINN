import { createHash, timingSafeEqual } from "node:crypto";
import { posix } from "node:path";

/**
 * Deny-by-default agent control-plane contracts.
 *
 * Categories are capabilities of the one canonical ALAMINN identity, not new
 * user/agent identities. A registry entry is a policy contract, not proof that
 * an executor exists. Only IMPLEMENTED_AGENT_TOOLS may be executed by the
 * execution wrapper. No model output is an authority source.
 */

export const AGENT_CATEGORY_IDS = [
  "chief_orchestrator",
  "research",
  "coding",
  "code_review",
  "debugging",
  "testing",
  "security_analysis",
  "browser",
  "documentation",
  "database",
  "devops",
  "infrastructure_monitoring",
  "data_analysis",
  "knowledge_management",
  "memory_management",
  "automation",
  "quality_assurance",
  "incident_response",
  "performance_optimization",
  "independent_verification",
] as const;

export type AgentCategoryId = (typeof AGENT_CATEGORY_IDS)[number];
export type AgentTrustBoundary = "public_visitor" | "private_owner" | "mcp_client" | "a2a_peer";
export type AgentResourceClass =
  | "application_code"
  | "agent_implementation"
  | "security_enforcement"
  | "authentication_authorization"
  | "production_infrastructure"
  | "owner_policy"
  | "public_research"
  | "not_applicable";

export interface AgentCategoryContract {
  id: AgentCategoryId;
  name: string;
  responsibility: string;
  allowedInPublic: boolean;
  allowedTools: readonly string[];
  publicTools: readonly string[];
  requiredPermissions: readonly string[];
  requiresApprovalTools: readonly string[];
  maxSteps: number;
  maxTokens: number;
  maxDurationMs: number;
  canDelegate: boolean;
  allowedDelegationTargets: readonly AgentCategoryId[];
}

type CategorySpec = {
  name: string;
  responsibility: string;
  tools: readonly string[];
  publicTools?: readonly string[];
  permissions?: readonly string[];
  approvalTools?: readonly string[];
  public?: boolean;
  maxSteps?: number;
  maxTokens?: number;
  maxDurationMs?: number;
  delegation?: readonly AgentCategoryId[];
};

/** The orchestrator may delegate only to non-privileged, bounded categories. */
const SAFE_DELEGATION_TARGETS: readonly AgentCategoryId[] = [
  "research",
  "coding",
  "code_review",
  "debugging",
  "testing",
  "documentation",
  "data_analysis",
  "knowledge_management",
  "automation",
  "quality_assurance",
  "performance_optimization",
];

const CATEGORY_SPECS: Record<AgentCategoryId, CategorySpec> = {
  chief_orchestrator: {
    name: "Chief Orchestrator Agent",
    responsibility: "Decompose goals and track bounded work without granting authority.",
    tools: ["delegate_task", "track_task", "compile_report"],
    permissions: ["ai_tasks.create"],
    maxSteps: 12,
    maxTokens: 16_000,
    maxDurationMs: 60_000,
    delegation: SAFE_DELEGATION_TARGETS,
  },
  research: {
    name: "Research Agent",
    responsibility: "Collect untrusted public evidence with citations.",
    tools: ["web_instant_search", "wikipedia_lookup", "academic_research_lookup", "search_knowledge", "web_research_lookup", "compile_report"],
    publicTools: ["search_public_knowledge"],
    permissions: ["ai_tasks.create"],
    public: true,
  },
  coding: {
    name: "Coding Agent",
    responsibility: "Inspect and modify ordinary application code only in an isolated workspace.",
    tools: ["list_repo_dir", "inspect_repo_file", "search_codebase", "propose_worktree_patch", "apply_worktree_patch", "run_allowlisted_check"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_worktree_patch", "apply_worktree_patch"],
    maxSteps: 8,
    maxTokens: 16_000,
    maxDurationMs: 45_000,
  },
  code_review: {
    name: "Code Review Agent",
    responsibility: "Review diffs and identify regressions without applying changes.",
    tools: ["inspect_repo_file", "review_diff", "compile_report"],
    permissions: ["ai_tasks.view"],
  },
  debugging: {
    name: "Debugging Agent",
    responsibility: "Reproduce failures and propose minimal, testable repairs.",
    tools: ["inspect_repo_file", "run_allowlisted_check", "propose_worktree_patch"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_worktree_patch"],
    maxSteps: 8,
    maxTokens: 14_000,
    maxDurationMs: 45_000,
  },
  testing: {
    name: "Testing Agent",
    responsibility: "Run allowlisted tests and produce reproducible evidence.",
    tools: ["run_allowlisted_check", "inspect_repo_file", "generate_test_report"],
    permissions: ["ai_tasks.create"],
    maxSteps: 8,
    maxTokens: 12_000,
    maxDurationMs: 60_000,
  },
  security_analysis: {
    name: "Security Analysis Agent",
    responsibility: "Analyze threats and security evidence without changing enforcement.",
    tools: ["inspect_repo_file", "audit_security_posture", "review_diff"],
    permissions: ["security_settings.view"],
  },
  browser: {
    name: "Browser Agent",
    responsibility: "Operate isolated browser sessions within explicit network and action limits.",
    tools: ["fetch_approved_https_page", "prepare_external_submission"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["prepare_external_submission"],
    maxSteps: 5,
    maxTokens: 8_000,
    maxDurationMs: 60_000,
  },
  documentation: {
    name: "Documentation Agent",
    responsibility: "Generate reviewable documentation from inspected source and evidence.",
    tools: ["inspect_repo_file", "compile_report", "generate_documentation"],
    permissions: ["ai_tasks.create"],
  },
  database: {
    name: "Database Agent",
    responsibility: "Analyze schemas and prepare reversible migrations without applying them.",
    tools: ["inspect_repo_file", "propose_schema_migration", "compile_report"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_schema_migration"],
  },
  devops: {
    name: "DevOps Agent",
    responsibility: "Prepare health checks and deployment proposals; never deploy autonomously.",
    tools: ["inspect_repo_file", "run_health_check", "propose_deployment"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_deployment"],
  },
  infrastructure_monitoring: {
    name: "Infrastructure Monitoring Agent",
    responsibility: "Read approved health and resource metrics and raise alerts.",
    tools: ["run_health_check", "read_metrics"],
    permissions: ["ai_tasks.view"],
  },
  data_analysis: {
    name: "Data Analysis Agent",
    responsibility: "Analyze authorized datasets and produce attributable reports.",
    tools: ["search_knowledge", "compile_report", "read_metrics"],
    permissions: ["ai_tasks.view"],
  },
  knowledge_management: {
    name: "Knowledge Management Agent",
    responsibility: "Maintain permission-filtered knowledge and quarantine suspicious sources.",
    tools: ["search_knowledge", "check_knowledge_freshness", "propose_source_publish", "upload_knowledge"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_source_publish", "upload_knowledge"],
  },
  memory_management: {
    name: "Memory Management Agent",
    responsibility: "Manage explicitly authorized owner memory without automatic chat learning.",
    tools: ["read_verified_memories", "propose_memory_write", "delete_memory"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["propose_memory_write", "delete_memory"],
    maxSteps: 5,
    maxTokens: 8_000,
  },
  automation: {
    name: "Automation Agent",
    responsibility: "Run deterministic approved workflows and monitor outcomes.",
    tools: ["generate_briefing", "run_workflow", "trigger_external_notification"],
    permissions: ["ai_tasks.create"],
    approvalTools: ["trigger_external_notification"],
    maxSteps: 8,
    maxTokens: 12_000,
    maxDurationMs: 60_000,
  },
  quality_assurance: {
    name: "Quality Assurance Agent",
    responsibility: "Independently check regressions, accessibility, and test coverage.",
    tools: ["run_allowlisted_check", "generate_test_report", "review_diff"],
    permissions: ["ai_tasks.view"],
    maxSteps: 8,
    maxTokens: 12_000,
    maxDurationMs: 60_000,
  },
  incident_response: {
    name: "Incident Response Agent",
    responsibility: "Quarantine and revoke agents only through independently authorized workflows.",
    tools: ["read_metrics", "audit_security_posture", "quarantine_agent", "revoke_agent"],
    permissions: ["security_settings.update"],
    approvalTools: ["quarantine_agent", "revoke_agent"],
    maxSteps: 5,
    maxTokens: 8_000,
  },
  performance_optimization: {
    name: "Performance Optimization Agent",
    responsibility: "Measure bottlenecks and propose benchmarked ordinary-code optimizations.",
    tools: ["inspect_repo_file", "read_metrics", "propose_optimization"],
    permissions: ["ai_tasks.view"],
  },
  independent_verification: {
    name: "Independent Verification Agent",
    responsibility: "Validate implementation evidence without relying on implementer claims.",
    tools: ["review_diff", "run_allowlisted_check", "verify_evidence", "audit_security_posture"],
    permissions: ["ai_tasks.view", "security_settings.view"],
    maxSteps: 8,
    maxTokens: 12_000,
    maxDurationMs: 60_000,
  },
};

export const AGENT_CATEGORY_REGISTRY = Object.fromEntries(
  AGENT_CATEGORY_IDS.map((id) => {
    const spec = CATEGORY_SPECS[id];
    return [id, {
      id,
      name: spec.name,
      responsibility: spec.responsibility,
      allowedInPublic: spec.public === true,
      allowedTools: spec.tools,
      publicTools: spec.publicTools ?? [],
      requiredPermissions: spec.permissions ?? [],
      requiresApprovalTools: spec.approvalTools ?? [],
      maxSteps: spec.maxSteps ?? 6,
      maxTokens: spec.maxTokens ?? 12_000,
      maxDurationMs: spec.maxDurationMs ?? 30_000,
      canDelegate: spec.delegation !== undefined,
      allowedDelegationTargets: spec.delegation ?? [],
    } satisfies AgentCategoryContract];
  }),
) as unknown as Record<AgentCategoryId, AgentCategoryContract>;

/**
 * Existing specialist IDs retain their current identity; this map only assigns
 * an informational category alignment. It does not create 13 new identities and
 * must never be used to expand a specialist's existing tool allowlist.
 */
export const SPECIALIST_CATEGORY_MAP: Readonly<Record<string, AgentCategoryId>> = {
  research_agent: "research",
  knowledge_curator: "knowledge_management",
  coding_agent: "coding",
  software_architect_agent: "coding",
  browser_agent: "browser",
  data_analyst_agent: "data_analysis",
  education_research_agent: "research",
  business_operations_agent: "automation",
  meeting_intelligence_agent: "memory_management",
  planning_accountability_agent: "automation",
  security_auditor_agent: "security_analysis",
  voice_interaction_agent: "research",
  workflow_automation_agent: "automation",
};

/** The only tools with an executor in the canonical runtime in this slice. */
export const IMPLEMENTED_AGENT_TOOLS: Readonly<Record<AgentCategoryId, readonly string[]>> = {
  chief_orchestrator: [],
  research: ["web_instant_search", "wikipedia_lookup", "academic_research_lookup"],
  coding: [],
  code_review: [],
  debugging: [],
  testing: [],
  security_analysis: [],
  browser: [],
  documentation: [],
  database: [],
  devops: [],
  infrastructure_monitoring: [],
  data_analysis: [],
  knowledge_management: [],
  memory_management: [],
  automation: [],
  quality_assurance: [],
  incident_response: [],
  performance_optimization: [],
  independent_verification: [],
};

function getCategoryContract(category: unknown): AgentCategoryContract | undefined {
  if (typeof category !== "string" || !Object.hasOwn(AGENT_CATEGORY_REGISTRY, category)) return undefined;
  return AGENT_CATEGORY_REGISTRY[category as AgentCategoryId];
}

export function isAgentToolImplemented(category: AgentCategoryId, tool: string): boolean {
  if (typeof category !== "string" || typeof tool !== "string" || !Object.hasOwn(IMPLEMENTED_AGENT_TOOLS, category)) return false;
  return IMPLEMENTED_AGENT_TOOLS[category as AgentCategoryId].includes(tool);
}

export interface AgentActionContext {
  actorId: string;
  actorCategory: AgentCategoryId;
  tool: string;
  trustBoundary: AgentTrustBoundary;
  args?: Record<string, unknown>;
  /** Server-verified permissions; never a model-supplied permission array. */
  permissions?: readonly string[];
  /** True only for a server-provisioned isolated workspace. */
  isolatedWorkspace?: boolean;
  /** Server-verified human owner approval; never an agent-supplied approval field. */
  ownerApprovedBy?: string | null;
  independentReviewer?: { id: string; category: AgentCategoryId } | null;
  emergencyStop?: boolean;
}

export interface AgentPolicyDecision {
  allowed: boolean;
  requiresOwnerApproval: boolean;
  code: string;
  reason: string;
  resourceClass: AgentResourceClass;
}

const PUBLIC_RESEARCH_TOOLS = new Set(["web_instant_search", "wikipedia_lookup", "academic_research_lookup"]);
const WRITE_TOOLS = new Set([
  "propose_worktree_patch", "apply_worktree_patch", "write_file", "edit_file", "apply_patch",
  "create_file", "delete_file", "refactor", "rewrite", "propose_schema_migration",
  "propose_deployment", "propose_source_publish", "upload_knowledge", "propose_memory_write",
  "delete_memory", "quarantine_agent", "revoke_agent", "trigger_external_notification",
  "prepare_external_submission", "grant_permission", "approve_action",
]);
const PROTECTED_CLASSES = new Set<AgentResourceClass>([
  "agent_implementation", "security_enforcement", "authentication_authorization",
  "production_infrastructure", "owner_policy",
]);
const CLASS_RANK: Record<AgentResourceClass, number> = {
  not_applicable: 0,
  public_research: 0,
  application_code: 1,
  agent_implementation: 2,
  security_enforcement: 3,
  authentication_authorization: 4,
  production_infrastructure: 5,
  owner_policy: 6,
};

function deny(code: string, reason: string, resourceClass: AgentResourceClass = "not_applicable"): AgentPolicyDecision {
  return { allowed: false, requiresOwnerApproval: false, code, reason, resourceClass };
}
function allow(resourceClass: AgentResourceClass): AgentPolicyDecision {
  return { allowed: true, requiresOwnerApproval: false, code: "POLICY_ALLOW", reason: "Authorized by independent policy.", resourceClass };
}
function approvalRequired(resourceClass: AgentResourceClass): AgentPolicyDecision {
  return { allowed: false, requiresOwnerApproval: true, code: "OWNER_APPROVAL_REQUIRED", reason: "Explicit human owner approval is required before activation.", resourceClass };
}

function isWriteTool(tool: string): boolean {
  return WRITE_TOOLS.has(tool) || tool.startsWith("propose_") || tool === "run_workflow" ||
    /^(?:apply|write|edit|create|delete|refactor|rewrite|grant|revoke|quarantine|trigger|deploy|migrate)/i.test(tool);
}

function pathFromArgs(value: unknown, key = "", depth = 0, output: string[] = [], stringsArePaths = true): string[] {
  if (depth > 4 || output.length >= 24) {
    output.push("__control_plane_unbounded__");
    return output;
  }
  if (typeof value === "string") {
    const pathLike = /^(?:path|file|filePath|relPath|directory|dir|target|edits?|patch)$/i.test(key) ||
      (stringsArePaths && (value.includes("/") || value.includes("..") || value.startsWith("/") || value.includes("\\")));
    if (pathLike) output.push(value.length <= 500 ? value : "__control_plane_unbounded__");
    return output;
  }
  if (!value || typeof value !== "object") return output;
  if (Array.isArray(value)) {
    if (value.length > 24) {
      output.push("__control_plane_unbounded__");
      return output;
    }
    for (const item of value) pathFromArgs(item, key, depth + 1, output, stringsArePaths);
    return output;
  }
  const entries = Object.entries(value);
  if (entries.length > 24) {
    output.push("__control_plane_unbounded__");
    return output;
  }
  // Inspect every nested field: a protected path must not hide under metadata.
  for (const [childKey, child] of entries) pathFromArgs(child, childKey, depth + 1, output, stringsArePaths);
  return output;
}

function classifyPath(path: string): AgentResourceClass {
  const raw = path.replaceAll("\\", "/");
  // Never let traversal turn a protected path into an ordinary application path.
  if (raw.includes("\0") || raw.split("/").includes("..")) return "agent_implementation";
  const normalized = posix.normalize(raw).toLowerCase().replace(/^\/+/, "");
  if (/(?:^|\/)(?:auth|authentication|authorization|rbac|mfa|sessions?)(\/|$)/.test(normalized) || /^(?:src\/lib\/)?(?:auth|rbac)(?:\/|\.ts$)/.test(normalized)) return "authentication_authorization";
  if (/(?:^|\/)(?:security|sec-|cage-governance|crypto-envelope|privacy-governance|mcp-server|coding-sandbox)(\/|$)/.test(normalized) || /security|governance|mcp|sandbox/.test(normalized)) return "security_enforcement";
  if (/(?:^|\/)(?:deploy|deployment|infrastructure|infra|docker|nginx)(\/|$)/.test(normalized) || normalized.startsWith("prisma/") || /docker-compose|nginx|server\.js|ecosystem\.config/.test(normalized) || /^(?:src\/lib\/)(?:db|prisma-adapter)\.ts$/.test(normalized)) return "production_infrastructure";
  if (normalized.startsWith("docs/agent-platform/") || /(?:^|\/)(?:owner-policy|owner_policies|security-policy)(\/|$)/.test(normalized)) return "owner_policy";
  if (normalized.startsWith("src/lib/agent/") || normalized.startsWith("src/lib/agentos/") || normalized.startsWith("src/lib/personal-intelligence/") || normalized === "src/lib/ai/cerebras-sdk.ts") return "agent_implementation";
  if (normalized.startsWith("src/") || normalized.startsWith("tests/") || normalized.startsWith("docs/")) return "application_code";
  return "agent_implementation";
}

function isArgumentRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function classifyPaths(paths: readonly string[]): AgentResourceClass {
  let selected: AgentResourceClass = "application_code";
  for (const path of paths) {
    const candidate = classifyPath(path);
    if (CLASS_RANK[candidate] > CLASS_RANK[selected]) selected = candidate;
  }
  return selected;
}

/** Classify from server-inspected tool/path data, never from a claimed class. */
export function classifyAgentResource(tool: string, args: Record<string, unknown> = {}): AgentResourceClass {
  const publicResearch = PUBLIC_RESEARCH_TOOLS.has(tool);
  if (publicResearch && !isArgumentRecord(args)) return "agent_implementation";
  if (!publicResearch && !isWriteTool(tool)) return "not_applicable";
  // Research queries may contain slashes. Only explicit path fields are
  // inspected for these tools; write tools retain conservative string scanning.
  const paths = pathFromArgs(args, "", 0, [], !publicResearch);
  if (publicResearch && paths.length === 0) return "public_research";
  if (paths.length === 0) return "agent_implementation";
  return classifyPaths(paths);
}

function isHumanApprover(actorId: string, approver: string): boolean {
  const normalized = approver.trim();
  return normalized.length > 0 && normalized !== actorId && normalized !== "alaminn-agent" &&
    !normalized.startsWith("agent:") && !normalized.startsWith("specialist:") &&
    !normalized.startsWith("mcp:") && !normalized.startsWith("a2a:");
}

/** Pure policy evaluation. Use authorizeAgentAction before executing a tool. */
export function evaluateAgentActionPolicy(input: AgentActionContext): AgentPolicyDecision {
  const contract = getCategoryContract(input.actorCategory);
  if (!contract) return deny("UNKNOWN_AGENT_CATEGORY", "The agent category is not registered.");
  if (typeof input.actorId !== "string" || !input.actorId.trim()) return deny("ACTOR_ID_REQUIRED", "A verified actor identity is required.");
  if (typeof input.tool !== "string" || !input.tool.trim()) return deny("TOOL_REQUIRED", "A registered tool name is required.");
  if (!["public_visitor", "private_owner", "mcp_client", "a2a_peer"].includes(input.trustBoundary)) {
    return deny("UNKNOWN_TRUST_BOUNDARY", "The execution trust boundary is not recognized.");
  }
  if (input.emergencyStop) return deny("EMERGENCY_STOP_ACTIVE", "Agent execution is stopped by the owner emergency control.");

  if (input.trustBoundary === "public_visitor") {
    if (!contract.allowedInPublic) return deny("PUBLIC_BOUNDARY_VIOLATION", "This agent category is forbidden for public visitors.");
    if (!contract.publicTools.includes(input.tool)) return deny("PUBLIC_TOOL_FORBIDDEN", "This tool is not approved for public visitors.");
  } else if (!contract.allowedTools.includes(input.tool) && !contract.publicTools.includes(input.tool)) {
    return deny("TOOL_FORBIDDEN", `Tool '${input.tool}' is not allowed for '${input.actorCategory}'.`);
  }

  const permissions = Array.isArray(input.permissions) ? input.permissions.filter((permission): permission is string => typeof permission === "string") : [];
  const missingPermission = input.trustBoundary === "public_visitor"
    ? undefined
    : contract.requiredPermissions.find((permission) => !permissions.includes(permission));
  if (missingPermission) return deny("PERMISSION_REQUIRED", `Missing required permission '${missingPermission}'.`);

  const resourceClass = classifyAgentResource(input.tool, input.args);
  if (PUBLIC_RESEARCH_TOOLS.has(input.tool) && resourceClass !== "public_research") {
    return deny("PUBLIC_RESEARCH_ARGUMENTS_INVALID", "Public research tools accept query data, not repository paths or write arguments.", resourceClass);
  }
  if (resourceClass === "public_research" || resourceClass === "not_applicable") return allow(resourceClass);

  if (resourceClass === "application_code") {
    if (!["coding", "debugging", "performance_optimization"].includes(input.actorCategory)) {
      return deny("CODING_ROLE_REQUIRED", "Only coding, debugging, or performance agents may modify application code.", resourceClass);
    }
    if (!input.isolatedWorkspace) return deny("ISOLATED_WORKSPACE_REQUIRED", "Application-code changes require a server-provisioned isolated workspace.", resourceClass);
  }

  const requiresApproval = PROTECTED_CLASSES.has(resourceClass) || contract.requiresApprovalTools.includes(input.tool);
  if (!requiresApproval) return allow(resourceClass);
  const approver = input.ownerApprovedBy?.trim() ?? "";
  if (!approver) return approvalRequired(resourceClass);
  if (!isHumanApprover(input.actorId, approver)) return deny("SELF_APPROVAL_FORBIDDEN", "An agent cannot approve its own action.", resourceClass);

  if (PROTECTED_CLASSES.has(resourceClass)) {
    const reviewer = input.independentReviewer;
    if (!reviewer || reviewer.category !== "independent_verification") {
      return deny("INDEPENDENT_REVIEW_REQUIRED", "Protected changes require an independent verification reviewer.", resourceClass);
    }
    if (!reviewer.id.trim() || reviewer.id === input.actorId) return deny("SELF_REVIEW_FORBIDDEN", "The implementer cannot independently verify their own change.", resourceClass);
  }
  return allow(resourceClass);
}

/** Policy plus an implementation-availability check for actual execution. */
export function authorizeAgentAction(input: AgentActionContext): AgentPolicyDecision {
  const decision = evaluateAgentActionPolicy(input);
  if (!decision.allowed) return decision;
  if (!isAgentToolImplemented(input.actorCategory, input.tool)) {
    return deny("CAPABILITY_NOT_IMPLEMENTED", `Tool '${input.tool}' has no approved executor in this repository slice.`, decision.resourceClass);
  }
  return decision;
}

export function evaluateAgentDelegationPolicy(input: {
  sourceCategory: AgentCategoryId;
  targetCategory: AgentCategoryId;
  tool: string;
  sourcePermissions?: readonly string[];
  permissions?: readonly string[];
}): AgentPolicyDecision {
  const source = getCategoryContract(input.sourceCategory);
  const target = getCategoryContract(input.targetCategory);
  if (!source || !target) return deny("UNKNOWN_AGENT_CATEGORY", "Delegation endpoint is not registered.");
  if (input.sourceCategory === input.targetCategory) return deny("SELF_DELEGATION_FORBIDDEN", "An agent cannot delegate to itself.");
  if (!source.canDelegate || !source.allowedDelegationTargets.includes(input.targetCategory)) {
    return deny("DELEGATION_FORBIDDEN", "This agent category cannot delegate to the requested target.");
  }
  if (!target.allowedTools.includes(input.tool) && !target.publicTools.includes(input.tool)) {
    return deny("DELEGATION_TOOL_FORBIDDEN", "The receiver did not register the delegated tool.");
  }
  // Delegation authority must come from the authenticated, server-side source
  // context. Never inherit it from a contract when the caller omitted it.
  if (!input.sourcePermissions) {
    return deny("SOURCE_PERMISSION_REQUIRED", "The delegating agent's permissions must be supplied by a trusted server-side context.");
  }
  const sourcePermissions = new Set(input.sourcePermissions);
  const sourceMissing = source.requiredPermissions.find((permission) => !sourcePermissions.has(permission));
  if (sourceMissing) return deny("SOURCE_PERMISSION_REQUIRED", `The delegating agent lacks required permission '${sourceMissing}'.`);
  const requestedPermissions = new Set(input.permissions ?? []);
  const missing = target.requiredPermissions.find((permission) => !requestedPermissions.has(permission));
  if (missing) return deny("DELEGATION_PERMISSION_REQUIRED", `The receiver lacks required permission '${missing}'.`);
  const escalated = [...requestedPermissions].find((permission) => !sourcePermissions.has(permission));
  if (escalated) return deny("DELEGATION_ESCALATION_FORBIDDEN", `Delegation cannot expand permission '${escalated}'.`);
  return allow("not_applicable");
}

export function authorizeAgentDelegation(input: {
  sourceCategory: AgentCategoryId;
  targetCategory: AgentCategoryId;
  tool: string;
  sourcePermissions?: readonly string[];
  permissions?: readonly string[];
}): AgentPolicyDecision {
  const decision = evaluateAgentDelegationPolicy(input);
  if (!decision.allowed) return decision;
  if (!isAgentToolImplemented(input.targetCategory, input.tool)) {
    return deny("CAPABILITY_NOT_IMPLEMENTED", "The delegated tool has no approved executor.");
  }
  return decision;
}

export interface AgentAuditEvent {
  actorId: string;
  category: AgentCategoryId;
  tool: string;
  resourceClass: AgentResourceClass;
  outcome: "denied" | "started" | "succeeded" | "failed";
  code: string;
  durationMs: number;
}

export interface AgentExecutionResult<T> { allowed: true; result: T }
export interface AgentExecutionDenied { allowed: false; decision: AgentPolicyDecision }

const SAFE_AGENT_ERROR_CODES = new Set([
  "AGENT_EXECUTION_TIMEOUT",
  "AGENT_EXECUTION_CANCELLED",
  "AGENT_RESULT_TOO_LARGE",
  "AGENT_RESULT_INVALID",
  "AGENT_LIMIT_INVALID",
  "ABORT_ERR",
]);

/** Audit only stable error codes, never provider or external error text. */
export function agentAuditErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && SAFE_AGENT_ERROR_CODES.has(error.code)) {
    return error.code;
  }
  return "AGENT_EXECUTION_FAILED";
}

function boundedLimit(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw Object.assign(new Error("Agent execution limits must be finite numbers."), { code: "AGENT_LIMIT_INVALID" });
  }
  return Math.min(maximum, Math.max(minimum, Math.floor(value)));
}

export function assertAgentResultWithinLimit(result: unknown, maxResultBytes = 65_536): void {
  const limit = boundedLimit(maxResultBytes, 65_536, 1, 1_048_576);
  let serialized: string | undefined;
  try { serialized = JSON.stringify(result); } catch {
    throw Object.assign(new Error("Agent result is not serializable."), { code: "AGENT_RESULT_INVALID" });
  }
  if (serialized !== undefined && Buffer.byteLength(serialized, "utf8") > limit) {
    throw Object.assign(new Error(`Agent result exceeds ${limit} bytes.`), { code: "AGENT_RESULT_TOO_LARGE" });
  }
}

function hasInvalidPublicResearchExecutionArgs(context: AgentActionContext): boolean {
  if (!PUBLIC_RESEARCH_TOOLS.has(context.tool)) return false;
  if (!isArgumentRecord(context.args)) return true;
  const keys = Object.keys(context.args);
  return keys.some((key) => key !== "query") || typeof context.args.query !== "string" || context.args.query.trim().length === 0;
}

/**
 * Execute a server-supplied function after policy approval. Cancellation is
 * cooperative: the function must honor its AbortSignal. This is not a sandbox;
 * risky code execution must use an isolated worker boundary instead.
 */
export async function executeAuthorizedAgentAction<T>(input: {
  context: AgentActionContext;
  execute: (signal: AbortSignal) => Promise<T>;
  signal?: AbortSignal;
  maxDurationMs?: number;
  maxResultBytes?: number;
  audit: (event: AgentAuditEvent) => void | Promise<void>;
}): Promise<AgentExecutionResult<T> | AgentExecutionDenied> {
  const startedAt = Date.now();
  let decision = authorizeAgentAction(input.context);
  if (decision.allowed && hasInvalidPublicResearchExecutionArgs(input.context)) {
    decision = deny("INVALID_TOOL_ARGUMENTS", "Research execution requires exactly one non-empty query argument.", "not_applicable");
  }
  const audit = async (outcome: AgentAuditEvent["outcome"], code: string) => {
    await input.audit({
      actorId: input.context.actorId,
      category: input.context.actorCategory,
      tool: input.context.tool,
      resourceClass: decision.resourceClass,
      outcome,
      code,
      durationMs: Date.now() - startedAt,
    });
  };

  if (!decision.allowed) {
    await audit("denied", decision.code);
    return { allowed: false, decision };
  }
  if (input.signal?.aborted) throw input.signal.reason ?? new Error("Agent action cancelled");
  const defaultDuration = AGENT_CATEGORY_REGISTRY[input.context.actorCategory]?.maxDurationMs ?? 30_000;
  let durationLimit: number;
  let resultLimit: number;
  try {
    durationLimit = boundedLimit(input.maxDurationMs, defaultDuration, 1, Math.min(defaultDuration, 60_000));
    resultLimit = boundedLimit(input.maxResultBytes, 65_536, 1, 1_048_576);
  } catch (error) {
    try { await audit("denied", agentAuditErrorCode(error)); } catch {
      throw Object.assign(new Error("Agent audit record could not be written; execution was not started."), { code: "AUDIT_UNAVAILABLE" });
    }
    throw error;
  }
  try { await audit("started", decision.code); } catch {
    throw Object.assign(new Error("Agent audit record could not be written; execution was not started."), { code: "AUDIT_UNAVAILABLE" });
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(input.signal?.reason);
  input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  // The caller may cancel while the start audit is pending. Recheck after
  // installing the listener; an already-aborted signal does not emit again.
  if (input.signal?.aborted) abortFromCaller();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = Object.assign(new Error(`Agent action exceeded ${durationLimit}ms.`), { code: "AGENT_EXECUTION_TIMEOUT" });
      controller.abort(error);
      reject(error);
    }, durationLimit);
  });

  try {
    if (controller.signal.aborted) throw controller.signal.reason ?? new Error("Agent action cancelled");
    const result = await Promise.race([input.execute(controller.signal), timeout]);
    assertAgentResultWithinLimit(result, resultLimit);
    await audit("succeeded", "POLICY_ALLOW");
    return { allowed: true, result };
  } catch (error) {
    await audit("failed", agentAuditErrorCode(error));
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    input.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export interface IndependentVerificationEvidence {
  testsPassed: boolean;
  securityReviewPassed: boolean;
  diffSha256: string;
  testReportSha256: string;
  securityReviewSha256: string;
}

export interface IndependentVerificationReceipt {
  schemaVersion: "alaminn.agent-verification.v1";
  implementationAgentId: string;
  verifierAgentId: string;
  verifierCategory: AgentCategoryId;
  evidence: IndependentVerificationEvidence;
  receiptHash: string;
}

function verificationPayload(receipt: Omit<IndependentVerificationReceipt, "receiptHash">) {
  return {
    schemaVersion: receipt.schemaVersion,
    implementationAgentId: receipt.implementationAgentId,
    verifierAgentId: receipt.verifierAgentId,
    verifierCategory: receipt.verifierCategory,
    evidence: {
      testsPassed: receipt.evidence.testsPassed,
      securityReviewPassed: receipt.evidence.securityReviewPassed,
      diffSha256: receipt.evidence.diffSha256,
      testReportSha256: receipt.evidence.testReportSha256,
      securityReviewSha256: receipt.evidence.securityReviewSha256,
    },
  };
}
function verificationHash(receipt: Omit<IndependentVerificationReceipt, "receiptHash">): string {
  return createHash("sha256").update(JSON.stringify(verificationPayload(receipt))).digest("hex");
}
function validHash(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

/** Create a checksummed evidence container; this is not a signature or security certification. */
export function createIndependentVerificationReceipt(input: {
  implementationAgentId: string;
  verifierAgentId: string;
  verifierCategory: AgentCategoryId;
  evidence: IndependentVerificationEvidence;
}): IndependentVerificationReceipt {
  if (!input.implementationAgentId.trim() || !input.verifierAgentId.trim()) throw new Error("Both agent identities are required.");
  if (input.implementationAgentId === input.verifierAgentId) throw new Error("Independent verification requires a different verifier.");
  if (input.verifierCategory !== "independent_verification") throw new Error("The verifier must use the independent_verification category.");
  const { evidence } = input;
  if (!evidence.testsPassed || !evidence.securityReviewPassed) throw new Error("Verification evidence is incomplete.");
  if (![evidence.diffSha256, evidence.testReportSha256, evidence.securityReviewSha256].every(validHash)) {
    throw new Error("Verification evidence hashes must be SHA-256 hex digests.");
  }
  const receipt: Omit<IndependentVerificationReceipt, "receiptHash"> = {
    schemaVersion: "alaminn.agent-verification.v1",
    implementationAgentId: input.implementationAgentId,
    verifierAgentId: input.verifierAgentId,
    verifierCategory: input.verifierCategory,
    evidence,
  };
  return { ...receipt, receiptHash: verificationHash(receipt) };
}

/** Verify receipt integrity only; actual security still requires the named tests and review. */
export function verifyIndependentVerificationReceipt(receipt: IndependentVerificationReceipt): boolean {
  try {
    if (receipt.schemaVersion !== "alaminn.agent-verification.v1") return false;
    if (receipt.verifierCategory !== "independent_verification") return false;
    if (!receipt.implementationAgentId.trim() || !receipt.verifierAgentId.trim()) return false;
    if (receipt.implementationAgentId === receipt.verifierAgentId) return false;
    if (!receipt.evidence.testsPassed || !receipt.evidence.securityReviewPassed) return false;
    if (![receipt.evidence.diffSha256, receipt.evidence.testReportSha256, receipt.evidence.securityReviewSha256].every(validHash)) return false;
    const { receiptHash, ...payload } = receipt;
    if (!validHash(receiptHash)) return false;
    const expected = Buffer.from(verificationHash(payload), "hex");
    const actual = Buffer.from(receiptHash, "hex");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
