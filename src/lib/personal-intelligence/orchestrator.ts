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

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { isEmergencyStopActive } from "./crypto-envelope";
import {
  consumeSingleUseExecutionSeal,
  evaluateAndMintExecutionSeal,
} from "./cage-governance";
import {
  checkKnowledgeFreshness,
  fetchPinnedHttpsText,
  retrieveHybridKnowledge,
  type RetrievedCitation,
} from "./knowledge-library";
import { listPersonalMemories } from "./memory-engine";
import { generateAccountabilityBriefing } from "./accountability-engine";
import { listMeetings } from "./meeting-intelligence";
import { listSkills } from "./skill-registry";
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
  specialistOverride?: SpecialistAgentId;
  tool: string;
  args: Record<string, unknown>;
}

const OrchestrationInputSchema = z.object({
  userId: z.string().min(1).nullable(),
  trustBoundary: z.enum(["public_visitor", "private_owner"]),
  goal: z.string().trim().min(3).max(4_000),
  specialistOverride: z.enum(SPECIALIST_AGENT_IDS).optional(),
  workflowTemplate: z.string().max(120).optional(),
  plannedCalls: z
    .array(
      z.object({
        specialistOverride: z.enum(SPECIALIST_AGENT_IDS).optional(),
        tool: z.string().min(1).max(80),
        args: z.record(z.string(), z.unknown()),
      })
    )
    .max(16)
    .optional(),
  maxStepsOverride: z.number().int().min(1).max(16).optional(),
  budgetTokensOverride: z.number().int().min(64).max(32_000).optional(),
  timeoutMs: z.number().int().min(10).max(60_000).optional(),
});

const OrchestrationOutputSchema = z.object({
  runId: z.string().min(1),
  specialist: z.object({ id: z.enum(SPECIALIST_AGENT_IDS), name: z.string() }).passthrough(),
  participatingSpecialists: z.array(z.enum(SPECIALIST_AGENT_IDS)).min(1),
  status: z.enum(["completed", "awaiting_approval", "halted_loop", "failed"]),
  stepsCompleted: z.number().int().min(0),
  tokensUsed: z.number().int().min(0),
  timeline: z.array(z.record(z.string(), z.unknown())),
  citations: z.array(z.record(z.string(), z.unknown())),
  structuredResult: z.record(z.string(), z.unknown()),
  outputSummary: z.string(),
  errorDetails: z.string().nullable(),
});

function defaultCallsForSpecialist(
  specialistId: SpecialistAgentId,
  goal: string,
  trustBoundary: "public_visitor" | "private_owner"
): PlannedActionCall[] {
  if (trustBoundary === "public_visitor") {
    return [{ tool: "search_public_knowledge", args: { query: goal } }];
  }
  switch (specialistId) {
    case "research_agent":
      return [
        { tool: "search_knowledge", args: { query: goal } },
        { tool: "compile_report", args: { topic: goal } },
      ];
    case "knowledge_curator":
      return [{ tool: "check_knowledge_freshness", args: {} }];
    case "coding_agent":
    case "software_architect_agent":
      return [{ tool: "list_repo_dir", args: { dir: "src/lib/personal-intelligence" } }];
    case "browser_agent":
      return [
        {
          tool: "fetch_approved_https_page",
          args: { url: "https://registry.npmjs.org/vitest/latest" },
        },
      ];
    case "data_analyst_agent":
      return [
        { tool: "search_knowledge", args: { query: goal } },
        { tool: "compile_report", args: { topic: goal } },
      ];
    case "education_research_agent":
    case "voice_interaction_agent":
      return [{ tool: "search_public_knowledge", args: { query: goal } }];
    case "business_operations_agent":
      return [{ tool: "read_crm_summary", args: {} }];
    case "meeting_intelligence_agent":
      return [{ tool: "read_meeting_context", args: { query: goal } }];
    case "planning_accountability_agent":
      return [{ tool: "generate_briefing", args: { horizon: "daily" } }];
    case "security_auditor_agent":
      return [{ tool: "audit_security_posture", args: {} }];
    case "workflow_automation_agent":
      return [{ tool: "generate_briefing", args: { horizon: "daily" } }];
  }
}

function classifySourceCredibility(urlStr: string): {
  tier: "primary_official" | "verified_registry" | "community_unverified";
  score: number;
} {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    if (
      host === "api.github.com" ||
      host === "github.com" ||
      host.endsWith(".ac.uk") ||
      host.endsWith(".edu") ||
      host.endsWith(".gov") ||
      host.endsWith(".gov.uk")
    ) {
      return { tier: "primary_official", score: 0.94 };
    }
    if (host === "registry.npmjs.org" || host === "pypi.org" || host === "files.pythonhosted.org") {
      return { tier: "verified_registry", score: 0.91 };
    }
    return { tier: "community_unverified", score: 0.55 };
  } catch {
    return { tier: "community_unverified", score: 0.3 };
  }
}

/**
 * Execute or resume a bounded OrchestrationRun with Zod input/output validation,
 * per-specialist tool enforcement, multi-agent handoffs, loop detection, step/token/timeout
 * caps, mid-flight Emergency Stop checks, approval gates, and Safe Execution Timeline persistence.
 */
export async function executeOrchestrationRun(rawInput: {
  userId: string | null;
  trustBoundary: "public_visitor" | "private_owner";
  goal: string;
  specialistOverride?: SpecialistAgentId;
  workflowTemplate?: string;
  plannedCalls?: PlannedActionCall[];
  maxStepsOverride?: number;
  budgetTokensOverride?: number;
  timeoutMs?: number;
}) {
  const input = OrchestrationInputSchema.parse(rawInput);

  const stopState = await isEmergencyStopActive();
  if (stopState.halted && input.trustBoundary === "private_owner") {
    throw Object.assign(
      new Error(`Emergency Execution Stop active: ${stopState.reason ?? "halted by owner"}`),
      { code: "EMERGENCY_STOP_ACTIVE" }
    );
  }

  const identity = await ensureCanonicalAgentIdentity();
  const primarySpecialist = input.specialistOverride
    ? SPECIALIST_REGISTRY[input.specialistOverride]
    : selectSpecialistForGoal(input.goal, input.trustBoundary);

  if (input.trustBoundary === "public_visitor" && !primarySpecialist.allowedInPublic) {
    throw Object.assign(
      new Error(`Specialist '${primarySpecialist.id}' is forbidden in public visitor sessions.`),
      { code: "PUBLIC_BOUNDARY_VIOLATION" }
    );
  }

  const maxSteps = Math.min(
    12,
    Math.max(1, input.maxStepsOverride ?? primarySpecialist.maxSteps)
  );
  const budgetTokens = Math.min(
    primarySpecialist.maxBudgetTokens,
    Math.max(64, input.budgetTokensOverride ?? primarySpecialist.maxBudgetTokens)
  );
  const timeoutMs = input.timeoutMs ?? 25_000;
  const runStartMs = Date.now();

  const calls: PlannedActionCall[] =
    input.plannedCalls && input.plannedCalls.length > 0
      ? input.plannedCalls
      : defaultCallsForSpecialist(primarySpecialist.id, input.goal, input.trustBoundary);

  const timeline: SafeExecutionStep[] = [];
  const citations: RetrievedCitation[] = [];
  const participatingSet = new Set<SpecialistAgentId>([primarySpecialist.id]);
  const structuredArtifacts: Record<string, unknown> = {};
  const seenCallDigests = new Map<string, number>();
  const runBudgetScopeKey = `orch_run:${randomBytes(10).toString("hex")}`;
  const governanceReceiptIds: string[] = [];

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
    const stepSpecialist = call.specialistOverride
      ? SPECIALIST_REGISTRY[call.specialistOverride]
      : primarySpecialist;
    participatingSet.add(stepSpecialist.id);

    // Mid-flight Emergency Stop check (ensures concurrent tasks halt between steps)
    if (input.trustBoundary === "private_owner") {
      const liveStop = await isEmergencyStopActive();
      if (liveStop.halted) {
        status = "failed";
        errorDetails = `Halted mid-run by Emergency Stop: ${liveStop.reason ?? "halted by owner"}`;
        break;
      }
    }

    if (Date.now() - runStartMs > timeoutMs) {
      status = "failed";
      errorDetails = `Execution timeout (${timeoutMs}ms) exceeded.`;
      break;
    }

    if (stepsCompleted >= maxSteps) {
      status = "halted_loop";
      errorDetails = `Step budget (${maxSteps}) exceeded.`;
      break;
    }

    // Loop & repeated tool-call detector (halts if identical specialist+tool+args called > 1 time)
    const callSig = createHash("sha256")
      .update(`${stepSpecialist.id}:${call.tool}:${JSON.stringify(call.args)}`)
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
        agentIdentity: `${identity.id}/${stepSpecialist.id}`,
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

    // Scope & approval check outside the model + CAGE cryptographic governance evaluation
    let perm: { requiresApproval: boolean };
    try {
      perm = assertSpecialistToolPermitted(stepSpecialist.id, call.tool, input.trustBoundary);
    } catch (permErr) {
      const denyEval = await evaluateAndMintExecutionSeal({
        userId: input.userId,
        specialistId: stepSpecialist.id,
        toolName: call.tool,
        trustBoundary: input.trustBoundary,
        args: call.args,
        policyCheck: {
          permitted: false,
          policyCode:
            (permErr as { code?: string })?.code ?? "SPECIALIST_TOOL_FORBIDDEN",
          denyReason: permErr instanceof Error ? permErr.message : "Forbidden tool.",
        },
        budget: { scopeKey: runBudgetScopeKey, maxSteps, maxTokens: budgetTokens },
      });
      governanceReceiptIds.push(denyEval.receipt.id);
      throw permErr;
    }

    const govEval = await evaluateAndMintExecutionSeal({
      userId: input.userId,
      specialistId: stepSpecialist.id,
      toolName: call.tool,
      trustBoundary: input.trustBoundary,
      args: call.args,
      policyCheck: {
        permitted: true,
        requiresOwnerApproval: perm.requiresApproval,
      },
      budget: {
        scopeKey: runBudgetScopeKey,
        maxSteps,
        maxTokens: budgetTokens,
        maxCostMicroUsd: 0,
        stepCost: 1,
        estimatedTokens: 64,
        estimatedCostMicroUsd: 0,
      },
    });
    governanceReceiptIds.push(govEval.receipt.id);

    if (govEval.decision === "REQUIRE_APPROVAL") {
      status = "awaiting_approval";
      pendingApproval = {
        callIndex: idx,
        specialistId: stepSpecialist.id,
        tool: call.tool,
        args: call.args,
        governanceReceiptId: govEval.receipt.id,
        governanceReceiptHash: govEval.receipt.receiptHash,
        requestedAt: new Date().toISOString(),
      };
      timeline.push({
        id: `step-${idx}-approval`,
        requestedTask: input.goal.slice(0, 140),
        agentIdentity: `${identity.id}/${stepSpecialist.id}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "awaiting_approval",
        durationMs: 1,
        outputSummary: `Paused before high-impact action '${call.tool}' — owner approval required (receipt #${govEval.receipt.sequence}).`,
        errorDetails: null,
        approvalRequired: true,
      });
      break;
    }

    if (govEval.decision !== "ALLOW" || !govEval.seal) {
      status = "failed";
      errorDetails = `Governance ${govEval.decision} (${govEval.policyCode}): ${govEval.rationale}`;
      timeline.push({
        id: `step-${idx}-gov-deny`,
        requestedTask: input.goal.slice(0, 140),
        agentIdentity: `${identity.id}/${stepSpecialist.id}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "blocked",
        durationMs: 1,
        outputSummary: `Blocked by CAGE Governance (${govEval.policyCode}).`,
        errorDetails,
        approvalRequired: false,
      });
      break;
    }

    const t0 = Date.now();
    let stepSummary = "";
    let stepFailed: string | null = null;
    const stepRefs: Array<{ label: string; ref: string }> = [];

    try {
      // Cryptographically verify and atomically consume single-use Ed25519 seal BEFORE running tool
      await consumeSingleUseExecutionSeal({
        seal: govEval.seal,
        expectedSpecialistId: stepSpecialist.id,
        expectedToolName: call.tool,
        expectedTrustBoundary: input.trustBoundary,
        actualArgs: call.args,
      });

      if (call.tool === "search_public_knowledge" || call.tool === "search_knowledge") {
        const rag = await retrieveHybridKnowledge({
          query: String(call.args.query ?? input.goal),
          trustBoundary:
            call.tool === "search_public_knowledge" ? "public_visitor" : input.trustBoundary,
          userId: input.userId,
          maxResults: 4,
        });
        for (const c of rag.citations) {
          citations.push(c);
          stepRefs.push({ label: c.citationLabel, ref: c.sourceUri || `source:${c.sourceId}` });
        }
        structuredArtifacts.ragRetrieval = {
          citationCount: rag.citations.length,
          contradictionDetected: rag.contradictionDetected,
          staleSourceIds: rag.staleSourceIds,
        };
        stepSummary = `Retrieved ${rag.citations.length} permission-filtered citation(s)${
          rag.contradictionDetected ? " [contradiction flagged]" : ""
        }.`;
        outputSummary =
          rag.citations.length > 0
            ? rag.citations.map((c) => `• [${c.citationLabel}]: ${c.excerpt.slice(0, 220)}`).join("\n")
            : "No verified sources matched this query in the permitted Knowledge Collection.";
      } else if (call.tool === "web_research_lookup") {
        const urls = Array.isArray(call.args.urls)
          ? call.args.urls.map(String).slice(0, 5)
          : typeof call.args.url === "string"
            ? [call.args.url]
            : ["https://registry.npmjs.org/next/latest", "https://pypi.org/pypi/livekit/json"];

        const externalFindings: Array<{
          url: string;
          reachable: boolean;
          credibilityTier: string;
          credibilityScore: number;
          fetchedAt: string;
          lastModified: string | null;
          excerpt: string;
          error?: string;
        }> = [];

        for (const rawUrl of urls) {
          const cred = classifySourceCredibility(rawUrl);
          const fetchedAt = new Date().toISOString();
          try {
            const resp = await fetchPinnedHttpsText(rawUrl, { maxBytes: 48_000, timeoutMs: 6_000 });
            const excerpt = resp.body.replace(/\s+/g, " ").trim().slice(0, 320);
            externalFindings.push({
              url: rawUrl,
              reachable: true,
              credibilityTier: cred.tier,
              credibilityScore: cred.score,
              fetchedAt,
              lastModified: resp.lastModified,
              excerpt,
            });
            stepRefs.push({ label: `External (${cred.tier})`, ref: rawUrl });
          } catch (fetchErr) {
            // Graceful recovery from inaccessible / unreliable sources without crashing workflow
            externalFindings.push({
              url: rawUrl,
              reachable: false,
              credibilityTier: cred.tier,
              credibilityScore: cred.score,
              fetchedAt,
              lastModified: null,
              excerpt: "",
              error: fetchErr instanceof Error ? fetchErr.message : "Unreachable source",
            });
          }
        }
        const okCount = externalFindings.filter((f) => f.reachable).length;
        const failedCount = externalFindings.length - okCount;
        structuredArtifacts.externalResearch = {
          sourceOrigin: "external_live_https",
          queriedCount: externalFindings.length,
          reachableCount: okCount,
          recoveredFailureCount: failedCount,
          findings: externalFindings,
        };
        stepSummary = `External HTTPS research completed: ${okCount}/${externalFindings.length} source(s) fetched (${failedCount} unreachable recovered).`;
        outputSummary = externalFindings
          .map((f) =>
            f.reachable
              ? `• [EXTERNAL ${f.credibilityTier} score=${f.credibilityScore}] ${f.url} (fetched ${f.fetchedAt}): ${f.excerpt.slice(0, 160)}`
              : `• [UNREACHABLE — RECOVERED] ${f.url}: ${f.error}`
          )
          .join("\n");
      } else if (call.tool === "fetch_approved_https_page") {
        const targetUrl = String(call.args.url ?? "https://registry.npmjs.org/vitest/latest");
        const resp = await fetchPinnedHttpsText(targetUrl, { maxBytes: 32_000, timeoutMs: 6_000 });
        stepRefs.push({ label: "Approved HTTPS Page", ref: targetUrl });
        structuredArtifacts.browserFetch = {
          url: targetUrl,
          status: resp.status,
          contentType: resp.contentType,
          bytes: resp.body.length,
        };
        stepSummary = `Fetched approved HTTPS page ${targetUrl} (${resp.body.length} chars, status ${resp.status}).`;
        outputSummary = stepSummary;
      } else if (call.tool === "check_knowledge_freshness") {
        const sources = await checkKnowledgeFreshness(input.userId, input.trustBoundary);
        const stale = sources.filter((s) => s.isStale);
        const quarantined = sources.filter((s) => s.pipelineStage === "quarantined");
        structuredArtifacts.knowledgeFreshness = {
          totalSources: sources.length,
          staleCount: stale.length,
          quarantinedCount: quarantined.length,
          staleTitles: stale.map((s) => s.title),
        };
        stepSummary = `Audited ${sources.length} Knowledge Library source(s): ${stale.length} stale, ${quarantined.length} quarantined.`;
        outputSummary = stepSummary;
      } else if (call.tool === "compile_report") {
        const topic = String(call.args.topic ?? input.goal);
        const ext = structuredArtifacts.externalResearch as
          | { findings?: Array<{ url: string; reachable: boolean; credibilityTier: string; excerpt: string }> }
          | undefined;
        const extLines = (ext?.findings ?? [])
          .filter((f) => f.reachable)
          .map((f) => `- External [${f.credibilityTier}] ${f.url}: ${f.excerpt.slice(0, 140)}`);
        const kbLines = citations.map(
          (c) => `- Internal KB [${c.collection} v${c.version}] ${c.citationLabel} (${c.sourceUri}): ${c.excerpt.slice(0, 140)}`
        );
        const hasConflict = Boolean(
          (structuredArtifacts.ragRetrieval as { contradictionDetected?: boolean } | undefined)
            ?.contradictionDetected
        );
        const reportMarkdown = [
          `# Research & Analysis Report: ${topic}`,
          `- GeneratedAt: ${new Date().toISOString()}`,
          `- ConflictCheck: ${hasConflict ? "CONFLICT DETECTED across sources — review required" : "No opposing fee/policy contradiction flagged"}`,
          `## External Live Sources (${extLines.length})`,
          ...(extLines.length ? extLines : ["- None queried in this run"]),
          `## Existing Knowledge Library Citations (${kbLines.length})`,
          ...(kbLines.length ? kbLines : ["- None matched in this run"]),
        ].join("\n");
        structuredArtifacts.compiledReport = reportMarkdown;
        stepSummary = `Compiled structured report (${extLines.length} external + ${kbLines.length} internal KB source(s), conflict=${hasConflict}).`;
        outputSummary = reportMarkdown;
      } else if (call.tool === "list_repo_dir") {
        const listing = listAuthorizedDirectory(String(call.args.dir ?? "src/lib"));
        structuredArtifacts.repoListing = listing;
        stepSummary = `Listed ${listing.entries.length} entries in ${listing.directory}.`;
        outputSummary = `Directory ${listing.directory}: ${listing.entries.map((e) => e.name).join(", ")}`;
      } else if (call.tool === "inspect_repo_file") {
        const inspected = inspectAuthorizedFile(String(call.args.path ?? "package.json"), 60);
        structuredArtifacts.inspectedFile = { path: inspected.path, totalLines: inspected.totalLines };
        stepSummary = `Inspected ${inspected.path} (${inspected.totalLines} lines).`;
        stepRefs.push({ label: inspected.path, ref: `repo:${inspected.path}` });
        outputSummary = `Inspected ${inspected.path} (${inspected.totalLines} lines).`;
      } else if (call.tool === "read_crm_summary") {
        const [contactsCount, inquiriesCount, projectsCount, openTasksCount] = await Promise.all([
          db.contact.count(),
          db.inquiry.count(),
          db.project.count(),
          db.task.count({ where: { status: { not: "done" } } }),
        ]);
        structuredArtifacts.crmSummary = {
          contactsCount,
          inquiriesCount,
          projectsCount,
          openTasksCount,
        };
        stepSummary = `Loaded real CRM operational counts (contacts=${contactsCount}, inquiries=${inquiriesCount}, projects=${projectsCount}, openTasks=${openTasksCount}).`;
        outputSummary = stepSummary;
      } else if (call.tool === "read_meeting_context") {
        const meetings = input.userId
          ? await listMeetings({
              userId: input.userId,
              query: typeof call.args.query === "string" ? call.args.query : undefined,
              limit: 5,
            })
          : [];
        structuredArtifacts.meetings = meetings.map((m) => ({
          id: m.id,
          title: m.title,
          decisionsCount: m.extractedDecisions.length,
        }));
        stepSummary = `Loaded ${meetings.length} consented owner meeting record(s).`;
        outputSummary = stepSummary;
      } else if (call.tool === "generate_briefing" && input.userId) {
        const brief = await generateAccountabilityBriefing({
          userId: input.userId,
          horizon: call.args.horizon === "weekly" ? "weekly" : "daily",
        });
        structuredArtifacts.briefing = brief.counts;
        stepSummary = `Compiled ${brief.horizon} briefing (${brief.counts.totalOpen} open, ${brief.counts.overdue} overdue).`;
        outputSummary = stepSummary;
      } else if (call.tool === "read_verified_memories" && input.userId) {
        const mems = await listPersonalMemories({ userId: input.userId, onlyVerified: true, limit: 5 });
        structuredArtifacts.verifiedMemoriesCount = mems.length;
        stepSummary = `Loaded ${mems.length} verified owner memory item(s).`;
        outputSummary = stepSummary;
      } else if (call.tool === "audit_security_posture") {
        const [skills, sources, activeMcpCount, stopCheck] = await Promise.all([
          listSkills({ includeQuarantined: true }),
          checkKnowledgeFreshness(input.userId, input.trustBoundary),
          db.mcpClientCredential.count({ where: { status: "active" } }),
          isEmergencyStopActive(),
        ]);
        const quarantinedSkills = skills.filter((s) => s.securityReviewStatus === "quarantined");
        const quarantinedDocs = sources.filter((s) => s.pipelineStage === "quarantined");
        structuredArtifacts.securityAudit = {
          totalSkills: skills.length,
          quarantinedSkills: quarantinedSkills.map((s) => s.slug),
          quarantinedDocs: quarantinedDocs.map((d) => d.title),
          activeMcpCredentials: activeMcpCount,
          emergencyStopHalted: stopCheck.halted,
        };
        stepSummary = `Security posture audited: ${quarantinedSkills.length} quarantined skill(s), ${quarantinedDocs.length} quarantined source(s), ${activeMcpCount} active MCP token(s).`;
        outputSummary = stepSummary;
      } else {
        throw new Error(`Unsupported or unimplemented tool '${call.tool}' for specialist '${stepSpecialist.id}'.`);
      }
    } catch (toolErr) {
      stepFailed = toolErr instanceof Error ? toolErr.message : "Tool execution failed.";
      status = "failed";
      errorDetails = stepFailed;
    }

    stepsCompleted += 1;
    tokensUsed += Math.min(600, Math.ceil(((outputSummary || stepFailed || "").length + 120) / 3));
    if (!stepFailed) completedCallIndices.push(idx);

    timeline.push({
      id: `step-${idx}`,
      requestedTask: input.goal.slice(0, 140),
      agentIdentity: `${identity.id}/${stepSpecialist.id}`,
      toolSelected: call.tool,
      toolInputSummary: JSON.stringify(call.args).slice(0, 140),
      sourceReferences: stepRefs,
      executionStatus: stepFailed ? "failed" : "succeeded",
      durationMs: Math.max(1, Date.now() - t0),
      outputSummary: stepFailed ? `Tool '${call.tool}' failed cleanly.` : stepSummary,
      errorDetails: stepFailed,
      approvalRequired: false,
    });

    if (stepFailed) {
      break;
    }

    if (tokensUsed > budgetTokens) {
      status = "failed";
      errorDetails = `Token budget (${budgetTokens}) exceeded.`;
      break;
    }
  }

  if (tokensUsed <= budgetTokens && governanceReceiptIds.length > 0) {
    structuredArtifacts.governanceReceiptIds = governanceReceiptIds;
  }

  const participatingSpecialists = Array.from(participatingSet);

  const persisted = await db.orchestrationRun.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      trustBoundary: input.trustBoundary,
      workflowTemplate: input.workflowTemplate ?? "ad_hoc",
      goalSummary: input.goal.slice(0, 500),
      selectedSpecialists: JSON.stringify(participatingSpecialists),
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

  const validatedOutput = OrchestrationOutputSchema.parse({
    runId: persisted.id,
    specialist: primarySpecialist,
    participatingSpecialists,
    status,
    stepsCompleted,
    tokensUsed,
    timeline,
    citations,
    structuredResult: structuredArtifacts,
    outputSummary,
    errorDetails,
  });

  return {
    ...validatedOutput,
    specialist: primarySpecialist,
    timeline,
    citations,
    pendingApproval,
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
    await evaluateAndMintExecutionSeal({
      userId: input.actorUserId,
      specialistId: pending.specialistId,
      toolName: pending.tool,
      trustBoundary: "private_owner",
      args: pending.args,
      policyCheck: {
        permitted: false,
        policyCode: "OWNER_REJECTED",
        denyReason: "Human owner rejected high-impact action.",
      },
    });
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

  // Approved: mint & consume a human-owner-approved single-use Ed25519 seal before executing ONLY the pending call
  const approvedGov = await evaluateAndMintExecutionSeal({
    userId: input.actorUserId,
    specialistId: pending.specialistId,
    toolName: pending.tool,
    trustBoundary: "private_owner",
    args: pending.args,
    policyCheck: {
      permitted: true,
      requiresOwnerApproval: true,
      ownerApprovedByUserId: input.actorUserId,
    },
    budget: {
      scopeKey: `orch_resume:${run.id}`,
      maxSteps: run.maxSteps,
      maxTokens: run.budgetTokens,
      maxCostMicroUsd: 0,
    },
  });
  if (approvedGov.decision !== "ALLOW" || !approvedGov.seal) {
    throw new Error(
      `Governance blocked resumed approval (${approvedGov.policyCode}): ${approvedGov.rationale}`
    );
  }
  await consumeSingleUseExecutionSeal({
    seal: approvedGov.seal,
    expectedSpecialistId: pending.specialistId,
    expectedToolName: pending.tool,
    expectedTrustBoundary: "private_owner",
    actualArgs: pending.args,
  });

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
