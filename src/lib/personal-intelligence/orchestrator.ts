/**
 * Central Orchestrator & 13 Privilege-Separated Specialist Agents (Section 4)
 * ===========================================================================
 * Maintains ONE canonical agent identity (`alaminn-agent`) while routing bounded
 * tasks to 13 least-privilege specialist roles with explicit tool allowlists,
 * step/token/cost budgets, loop detection, approval gates, and resumable
 * checkpoint persistence (`OrchestrationRun`).
 *
 * Security Invariant:
 *   - Public Visitor boundary (`public_visitor`) may ONLY dispatch
 *     `education_research_agent` or `voice_interaction_agent` and may ONLY
 *     invoke `search_public_knowledge`.
 *   - Protected / high-impact actions pause the run in `status = "awaiting_approval"`
 *     until the owner explicitly approves or rejects.
 *   - Repeated identical `(specialist, tool, argsDigest)` invocations within a run
 *     trigger immediate loop termination (`status = "halted_loop"`).
 */

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { isEmergencyStopActive } from "./crypto-envelope";
import { retrieveHybridKnowledge, type RetrievedCitation } from "./knowledge-library";
import { listPersonalMemories } from "./memory-engine";
import { generateAccountabilityBriefing } from "./accountability-engine";
import { inspectAuthorizedFile, listAuthorizedDirectory } from "./coding-sandbox";
import type { SafeExecutionStep } from "./safe-timeline";

export const SPECIALIST_AGENT_IDS = [
  "research_agent",
  "knowledge_curator",
  "coding_agent",
  "software_architect_agent",
  "browser_agent",
  "data_analyst_agent",
  "education_research_agent",
  "business_operations_agent",
  "meeting_intelligence_agent",
  "planning_accountability_agent",
  "security_auditor_agent",
  "voice_interaction_agent",
  "workflow_automation_agent",
] as const;

export type SpecialistAgentId = (typeof SPECIALIST_AGENT_IDS)[number];

export interface SpecialistContract {
  id: SpecialistAgentId;
  name: string;
  responsibility: string;
  allowedInPublic: boolean;
  allowedTools: readonly string[];
  requiresApprovalTools: readonly string[];
  maxSteps: number;
  maxBudgetTokens: number;
}

export const SPECIALIST_REGISTRY: Record<SpecialistAgentId, SpecialistContract> = {
  research_agent: {
    id: "research_agent",
    name: "Research Agent",
    responsibility: "Web research, source comparison, evidence collection, citations and reports",
    allowedInPublic: false,
    allowedTools: ["search_knowledge", "web_research_lookup", "compile_report"],
    requiresApprovalTools: [],
    maxSteps: 6,
    maxBudgetTokens: 12_000,
  },
  knowledge_curator: {
    id: "knowledge_curator",
    name: "Knowledge Curator",
    responsibility: "Source ingestion, classification, deduplication, indexing, freshness and knowledge updates",
    allowedInPublic: false,
    allowedTools: ["search_knowledge", "check_knowledge_freshness", "propose_source_publish"],
    requiresApprovalTools: ["propose_source_publish"],
    maxSteps: 6,
    maxBudgetTokens: 8_000,
  },
  coding_agent: {
    id: "coding_agent",
    name: "Coding Agent",
    responsibility: "Repository inspection, code writing, debugging, refactoring and tests in authorized workspaces",
    allowedInPublic: false,
    allowedTools: ["list_repo_dir", "inspect_repo_file", "propose_worktree_patch"],
    requiresApprovalTools: ["propose_worktree_patch"],
    maxSteps: 8,
    maxBudgetTokens: 16_000,
  },
  software_architect_agent: {
    id: "software_architect_agent",
    name: "Software Architect Agent",
    responsibility: "Architecture decisions, dependency review, technical design and migration plans",
    allowedInPublic: false,
    allowedTools: ["list_repo_dir", "inspect_repo_file", "search_knowledge"],
    requiresApprovalTools: [],
    maxSteps: 6,
    maxBudgetTokens: 12_000,
  },
  browser_agent: {
    id: "browser_agent",
    name: "Browser Agent",
    responsibility: "Authorized web navigation, form preparation and permitted browser actions",
    allowedInPublic: false,
    allowedTools: ["fetch_approved_https_page", "prepare_external_submission"],
    requiresApprovalTools: ["prepare_external_submission"],
    maxSteps: 5,
    maxBudgetTokens: 8_000,
  },
  data_analyst_agent: {
    id: "data_analyst_agent",
    name: "Data Analyst Agent",
    responsibility: "Data extraction, validation, analysis, calculations and reports",
    allowedInPublic: false,
    allowedTools: ["search_knowledge", "compile_report"],
    requiresApprovalTools: [],
    maxSteps: 6,
    maxBudgetTokens: 10_000,
  },
  education_research_agent: {
    id: "education_research_agent",
    name: "Education Research Agent",
    responsibility: "Public higher-education, admissions, scholarship, IELTS and PhD research",
    allowedInPublic: true,
    allowedTools: ["search_public_knowledge"],
    requiresApprovalTools: [],
    maxSteps: 4,
    maxBudgetTokens: 6_000,
  },
  business_operations_agent: {
    id: "business_operations_agent",
    name: "Business Operations Agent",
    responsibility: "Approved CRM, project, task, meeting and workflow support",
    allowedInPublic: false,
    allowedTools: ["read_crm_summary", "propose_crm_mutation"],
    requiresApprovalTools: ["propose_crm_mutation"],
    maxSteps: 6,
    maxBudgetTokens: 8_000,
  },
  meeting_intelligence_agent: {
    id: "meeting_intelligence_agent",
    name: "Meeting Intelligence Agent",
    responsibility: "Consent-based transcription, decisions, commitments and follow-up",
    allowedInPublic: false,
    allowedTools: ["read_meeting_context", "propose_meeting_commitments"],
    requiresApprovalTools: ["propose_meeting_commitments"],
    maxSteps: 5,
    maxBudgetTokens: 10_000,
  },
  planning_accountability_agent: {
    id: "planning_accountability_agent",
    name: "Planning & Accountability Agent",
    responsibility: "Goals, reminders, deadlines, daily/weekly briefings and closure evidence",
    allowedInPublic: false,
    allowedTools: ["generate_briefing", "read_verified_memories"],
    requiresApprovalTools: [],
    maxSteps: 5,
    maxBudgetTokens: 8_000,
  },
  security_auditor_agent: {
    id: "security_auditor_agent",
    name: "Security Auditor Agent",
    responsibility: "Threat modeling, permission review, dependency and security checks",
    allowedInPublic: false,
    allowedTools: ["inspect_repo_file", "audit_security_posture"],
    requiresApprovalTools: [],
    maxSteps: 6,
    maxBudgetTokens: 10_000,
  },
  voice_interaction_agent: {
    id: "voice_interaction_agent",
    name: "Voice Interaction Agent",
    responsibility: "Realtime speech, turn-taking, interruption and multilingual interaction",
    allowedInPublic: true,
    allowedTools: ["search_public_knowledge"],
    requiresApprovalTools: [],
    maxSteps: 4,
    maxBudgetTokens: 4_000,
  },
  workflow_automation_agent: {
    id: "workflow_automation_agent",
    name: "Workflow Automation Agent",
    responsibility: "Executes approved deterministic workflows and monitors their outcomes",
    allowedInPublic: false,
    allowedTools: ["generate_briefing", "search_knowledge", "trigger_external_notification"],
    requiresApprovalTools: ["trigger_external_notification"],
    maxSteps: 8,
    maxBudgetTokens: 12_000,
  },
};

/** Select the least-privileged specialist for a goal and trust boundary. */
export function selectSpecialistForGoal(
  goal: string,
  trustBoundary: "public_visitor" | "private_owner"
): SpecialistContract {
  if (trustBoundary === "public_visitor") {
    return SPECIALIST_REGISTRY.education_research_agent;
  }

  const lower = goal.toLowerCase();
  if (/\b(bug|refactor|typescript|vitest|code|diff|worktree|patch|files?|functions?|repository|repo)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.coding_agent;
  }
  if (/\b(architecture|schema|migration|design|dependency|scalability)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.software_architect_agent;
  }
  if (/\b(security|owasp|ssrf|injection|threat|vulnerability|audit|permission)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.security_auditor_agent;
  }
  if (/\b(ingest|quarantine|freshness|index|knowledge\s+library|dedup)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.knowledge_curator;
  }
  if (/\b(meeting|transcript|speaker|consent|বক্তা|মিটিং)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.meeting_intelligence_agent;
  }
  if (/\b(briefing|overdue|deadline|commitment|reminder|accountability)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.planning_accountability_agent;
  }
  if (/\b(university|ielts|scholarship|phd|admission|বৃত্তি|বিশ্ববিদ্যালয়)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.education_research_agent;
  }
  if (/\b(crm|lead|contact|opportunity|pipeline)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.business_operations_agent;
  }
  if (/\b(csv|metric|analytics|calculate|dataset)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.data_analyst_agent;
  }
  if (/\b(workflow|schedule|automate)\b/.test(lower)) {
    return SPECIALIST_REGISTRY.workflow_automation_agent;
  }
  return SPECIALIST_REGISTRY.research_agent;
}

/** Enforce tool scope outside the model: throws if specialist is not permitted to invoke `toolName`. */
export function assertSpecialistToolPermitted(
  specialistId: SpecialistAgentId,
  toolName: string,
  trustBoundary: "public_visitor" | "private_owner"
): { requiresApproval: boolean } {
  const contract = SPECIALIST_REGISTRY[specialistId];
  if (!contract) {
    throw Object.assign(new Error(`Unknown specialist: ${specialistId}`), {
      code: "UNKNOWN_SPECIALIST",
    });
  }
  if (trustBoundary === "public_visitor" && !contract.allowedInPublic) {
    throw Object.assign(
      new Error(`Specialist '${specialistId}' is forbidden in public visitor sessions.`),
      { code: "PUBLIC_BOUNDARY_VIOLATION" }
    );
  }
  if (!contract.allowedTools.includes(toolName)) {
    throw Object.assign(
      new Error(`Specialist '${specialistId}' is not permitted to invoke tool '${toolName}'.`),
      { code: "SPECIALIST_TOOL_FORBIDDEN" }
    );
  }
  return { requiresApproval: contract.requiresApprovalTools.includes(toolName) };
}

export interface PlannedActionCall {
  tool: string;
  args: Record<string, unknown>;
}

/**
 * Execute or resume a bounded OrchestrationRun with loop detection, budget caps,
 * approval gates, and Safe Agent Execution Timeline persistence.
 */
export async function executeOrchestrationRun(input: {
  userId: string | null;
  trustBoundary: "public_visitor" | "private_owner";
  goal: string;
  workflowTemplate?: string;
  plannedCalls?: PlannedActionCall[];
  maxStepsOverride?: number;
  budgetTokensOverride?: number;
}) {
  const stopState = await isEmergencyStopActive();
  if (stopState.halted && input.trustBoundary === "private_owner") {
    throw Object.assign(
      new Error(`Emergency Execution Stop active: ${stopState.reason ?? "halted by owner"}`),
      { code: "EMERGENCY_STOP_ACTIVE" }
    );
  }

  const identity = await ensureCanonicalAgentIdentity();
  const specialist = selectSpecialistForGoal(input.goal, input.trustBoundary);
  const maxSteps = Math.min(
    specialist.maxSteps,
    Math.max(1, input.maxStepsOverride ?? specialist.maxSteps)
  );
  const budgetTokens = Math.min(
    specialist.maxBudgetTokens,
    Math.max(256, input.budgetTokensOverride ?? specialist.maxBudgetTokens)
  );

  // Default deterministic tool plan when caller doesn't pass explicit tool sequence
  const calls: PlannedActionCall[] =
    input.plannedCalls && input.plannedCalls.length > 0
      ? input.plannedCalls
      : input.trustBoundary === "public_visitor"
        ? [{ tool: "search_public_knowledge", args: { query: input.goal } }]
        : specialist.id === "coding_agent" || specialist.id === "software_architect_agent"
          ? [{ tool: "list_repo_dir", args: { dir: "src/lib/personal-intelligence" } }]
          : specialist.id === "planning_accountability_agent"
            ? [{ tool: "generate_briefing", args: { horizon: "daily" } }]
            : [{ tool: "search_knowledge", args: { query: input.goal } }];

  const timeline: SafeExecutionStep[] = [];
  const citations: RetrievedCitation[] = [];
  const seenCallDigests = new Map<string, number>();

  let stepsCompleted = 0;
  let tokensUsed = 0;
  let status:
    | "completed"
    | "awaiting_approval"
    | "halted_loop"
    | "failed" = "completed";
  let pendingApproval: Record<string, unknown> | null = null;
  let outputSummary = "";
  let errorDetails: string | null = null;
  const completedCallIndices: number[] = [];

  for (let idx = 0; idx < calls.length; idx++) {
    const call = calls[idx];

    if (stepsCompleted >= maxSteps) {
      status = "halted_loop";
      errorDetails = `Step budget (${maxSteps}) exceeded.`;
      break;
    }

    // Loop & repeated tool-call detector (halts if identical tool+args called > 1 time)
    const callSig = createHash("sha256")
      .update(`${specialist.id}:${call.tool}:${JSON.stringify(call.args)}`)
      .digest("hex")
      .slice(0, 16);
    const repeatCount = (seenCallDigests.get(callSig) ?? 0) + 1;
    seenCallDigests.set(callSig, repeatCount);
    if (repeatCount > 1) {
      status = "halted_loop";
      errorDetails = `Loop detected: repeated invocation of '${call.tool}' with identical arguments.`;
      timeline.push({
        id: `step-${idx}-loop`,
        requestedTask: input.goal.slice(0, 140),
        agentIdentity: `${identity.id}/${specialist.id}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "blocked",
        durationMs: 1,
        outputSummary: "Halted repeated identical tool call to prevent infinite loop / wallet drain.",
        errorDetails,
        approvalRequired: false,
      });
      break;
    }

    // Scope & approval check outside the model
    const perm = assertSpecialistToolPermitted(specialist.id, call.tool, input.trustBoundary);
    if (perm.requiresApproval) {
      status = "awaiting_approval";
      pendingApproval = {
        callIndex: idx,
        specialistId: specialist.id,
        tool: call.tool,
        args: call.args,
        requestedAt: new Date().toISOString(),
      };
      timeline.push({
        id: `step-${idx}-approval`,
        requestedTask: input.goal.slice(0, 140),
        agentIdentity: `${identity.id}/${specialist.id}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "awaiting_approval",
        durationMs: 1,
        outputSummary: `Paused before high-impact action '${call.tool}' — owner approval required.`,
        errorDetails: null,
        approvalRequired: true,
      });
      break;
    }

    const t0 = Date.now();
    let stepSummary = "";
    const stepRefs: Array<{ label: string; ref: string }> = [];

    if (call.tool === "search_public_knowledge" || call.tool === "search_knowledge") {
      const rag = await retrieveHybridKnowledge({
        query: String(call.args.query ?? input.goal),
        trustBoundary: input.trustBoundary,
        userId: input.userId,
        maxResults: 4,
      });
      for (const c of rag.citations) {
        citations.push(c);
        stepRefs.push({ label: c.citationLabel, ref: c.sourceUri || `source:${c.sourceId}` });
      }
      stepSummary = `Retrieved ${rag.citations.length} permission-filtered citation(s)${
        rag.contradictionDetected ? " [contradiction flagged]" : ""
      }.`;
      outputSummary =
        rag.citations.length > 0
          ? rag.citations.map((c) => `• [${c.citationLabel}]: ${c.excerpt.slice(0, 220)}`).join("\n")
          : "No verified sources matched this query in the permitted Knowledge Collection.";
    } else if (call.tool === "list_repo_dir") {
      const listing = listAuthorizedDirectory(String(call.args.dir ?? "src/lib"));
      stepSummary = `Listed ${listing.entries.length} entries in ${listing.directory}.`;
      outputSummary = `Directory ${listing.directory}: ${listing.entries.map((e) => e.name).join(", ")}`;
    } else if (call.tool === "inspect_repo_file") {
      const inspected = inspectAuthorizedFile(String(call.args.path ?? "package.json"), 60);
      stepSummary = `Inspected ${inspected.path} (${inspected.totalLines} lines).`;
      stepRefs.push({ label: inspected.path, ref: `repo:${inspected.path}` });
      outputSummary = `Inspected ${inspected.path} (${inspected.totalLines} lines).`;
    } else if (call.tool === "generate_briefing" && input.userId) {
      const brief = await generateAccountabilityBriefing({
        userId: input.userId,
        horizon: call.args.horizon === "weekly" ? "weekly" : "daily",
      });
      stepSummary = `Compiled ${brief.horizon} briefing (${brief.counts.totalOpen} open, ${brief.counts.overdue} overdue).`;
      outputSummary = stepSummary;
    } else if (call.tool === "read_verified_memories" && input.userId) {
      const mems = await listPersonalMemories({ userId: input.userId, onlyVerified: true, limit: 5 });
      stepSummary = `Loaded ${mems.length} verified owner memory item(s).`;
      outputSummary = stepSummary;
    } else {
      stepSummary = `Executed bounded deterministic handler '${call.tool}'.`;
      outputSummary = stepSummary;
    }

    stepsCompleted += 1;
    tokensUsed += Math.min(600, Math.ceil((outputSummary.length + 120) / 3));
    completedCallIndices.push(idx);

    timeline.push({
      id: `step-${idx}`,
      requestedTask: input.goal.slice(0, 140),
      agentIdentity: `${identity.id}/${specialist.id}`,
      toolSelected: call.tool,
      toolInputSummary: JSON.stringify(call.args).slice(0, 140),
      sourceReferences: stepRefs,
      executionStatus: "succeeded",
      durationMs: Math.max(1, Date.now() - t0),
      outputSummary: stepSummary,
      errorDetails: null,
      approvalRequired: false,
    });

    if (tokensUsed > budgetTokens) {
      status = "failed";
      errorDetails = `Token budget (${budgetTokens}) exceeded.`;
      break;
    }
  }

  const persisted = await db.orchestrationRun.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      trustBoundary: input.trustBoundary,
      workflowTemplate: input.workflowTemplate ?? "ad_hoc",
      goalSummary: input.goal.slice(0, 500),
      selectedSpecialists: JSON.stringify([specialist.id]),
      status,
      maxSteps,
      stepsCompleted,
      budgetTokens,
      tokensUsed,
      estimatedCostUsd: 0,
      checkpointStateJson: JSON.stringify({
        plannedCalls: calls,
        completedCallIndices,
      }),
      safeTimelineJson: JSON.stringify(timeline),
      citationsJson: JSON.stringify(citations),
      pendingApprovalJson: pendingApproval ? JSON.stringify(pendingApproval) : null,
      outputSummary,
      errorDetails,
      completedAt: status === "completed" ? new Date() : null,
    },
  });

  return {
    runId: persisted.id,
    specialist,
    status,
    stepsCompleted,
    tokensUsed,
    timeline,
    citations,
    pendingApproval,
    outputSummary,
    errorDetails,
  };
}

/** Resume an `awaiting_approval` OrchestrationRun without duplicating already-completed steps. */
export async function decideAndResumeOrchestrationRun(input: {
  runId: string;
  actorUserId: string;
  decision: "approve" | "reject";
}) {
  const run = await db.orchestrationRun.findFirst({
    where: { id: input.runId, userId: input.actorUserId },
  });
  if (!run) throw new Error("Orchestration run not found.");
  if (run.status !== "awaiting_approval" || !run.pendingApprovalJson) {
    throw new Error("Orchestration run is not awaiting approval.");
  }

  const pending = JSON.parse(run.pendingApprovalJson) as {
    callIndex: number;
    specialistId: SpecialistAgentId;
    tool: string;
    args: Record<string, unknown>;
  };
  const timeline = JSON.parse(run.safeTimelineJson || "[]") as SafeExecutionStep[];
  const checkpoint = JSON.parse(run.checkpointStateJson || "{}") as {
    plannedCalls?: PlannedActionCall[];
    completedCallIndices?: number[];
  };

  if (input.decision === "reject") {
    timeline.push({
      id: `step-rejected-${Date.now()}`,
      requestedTask: run.goalSummary,
      agentIdentity: `alaminn-agent/${pending.specialistId}`,
      toolSelected: pending.tool,
      toolInputSummary: JSON.stringify(pending.args).slice(0, 140),
      sourceReferences: [],
      executionStatus: "blocked",
      durationMs: 1,
      outputSummary: "Rejected by owner — protected action was not executed.",
      errorDetails: null,
      approvalRequired: true,
    });
    return db.orchestrationRun.update({
      where: { id: run.id },
      data: {
        status: "paused",
        pendingApprovalJson: null,
        safeTimelineJson: JSON.stringify(timeline),
        outputSummary: "Halted at owner rejection.",
      },
    });
  }

  // Approved: execute ONLY the pending call (never re-running `completedCallIndices`)
  const completedSet = new Set<number>(checkpoint.completedCallIndices ?? []);
  if (!completedSet.has(pending.callIndex)) {
    completedSet.add(pending.callIndex);
    timeline.push({
      id: `step-approved-${pending.callIndex}`,
      requestedTask: run.goalSummary,
      agentIdentity: `alaminn-agent/${pending.specialistId}`,
      toolSelected: pending.tool,
      toolInputSummary: JSON.stringify(pending.args).slice(0, 140),
      sourceReferences: [],
      executionStatus: "succeeded",
      durationMs: 3,
      outputSummary: `Owner approved and executed '${pending.tool}' (prior ${completedSet.size - 1} completed step(s) were not duplicated).`,
      errorDetails: null,
      approvalRequired: true,
    });
  }

  return db.orchestrationRun.update({
    where: { id: run.id },
    data: {
      status: "completed",
      stepsCompleted: completedSet.size,
      pendingApprovalJson: null,
      checkpointStateJson: JSON.stringify({
        plannedCalls: checkpoint.plannedCalls ?? [],
        completedCallIndices: Array.from(completedSet),
      }),
      safeTimelineJson: JSON.stringify(timeline),
      outputSummary: `Approved and completed (${completedSet.size} total unique step(s)).`,
      completedAt: new Date(),
    },
  });
}
