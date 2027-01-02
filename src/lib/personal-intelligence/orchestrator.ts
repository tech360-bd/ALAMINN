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
  type ExecutionSealToken,
} from "./cage-governance";
import {
  KNOWLEDGE_COLLECTIONS,
  KNOWLEDGE_SOURCE_TYPES,
  checkKnowledgeFreshness,
  fetchPinnedHttpsText,
  ingestKnowledgeSource,
  retrieveHybridKnowledge,
  type RetrievedCitation,
} from "./knowledge-library";
import { listPersonalMemories } from "./memory-engine";
import { createCommitment, generateAccountabilityBriefing } from "./accountability-engine";
import { getMeetingById, listMeetings } from "./meeting-intelligence";
import { listSkills } from "./skill-registry";
import {
  dispatchIsolatedWorktreeProposal,
  inspectAuthorizedFile,
  listAuthorizedDirectory,
} from "./coding-sandbox";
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

type OrchestrationCheckpointState = {
  plannedCalls?: PlannedActionCall[];
  completedCallIndices?: number[];
  structuredArtifacts?: Record<string, unknown>;
};

const PlannedActionCallSchema = z.object({
  specialistOverride: z.enum(SPECIALIST_AGENT_IDS).optional(),
  tool: z.string().min(1).max(80),
  args: z.record(z.string(), z.unknown()),
}).strict();

const OrchestrationInputSchema = z.object({
  userId: z.string().min(1).nullable(),
  trustBoundary: z.enum(["public_visitor", "private_owner"]),
  goal: z.string().trim().min(3).max(4_000),
  specialistOverride: z.enum(SPECIALIST_AGENT_IDS).optional(),
  workflowTemplate: z.string().max(120).optional(),
  plannedCalls: z.array(PlannedActionCallSchema).max(16).optional(),
  maxStepsOverride: z.number().int().min(1).max(16).optional(),
  budgetTokensOverride: z.number().int().min(64).max(32_000).optional(),
  timeoutMs: z.number().int().min(10).max(60_000).optional(),
});

const PendingOrchestrationApprovalSchema = z.object({
  callIndex: z.number().int().nonnegative(),
  specialistId: z.enum(SPECIALIST_AGENT_IDS),
  tool: z.string().min(1).max(80),
  args: z.record(z.string(), z.unknown()),
}).passthrough();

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

type OrchestrationToolExecutionInput = Pick<
  z.infer<typeof OrchestrationInputSchema>,
  "userId" | "trustBoundary" | "goal"
> & {
  call: PlannedActionCall;
  stepSpecialist: SpecialistContract;
  seal: ExecutionSealToken;
  citations: RetrievedCitation[];
  structuredArtifacts: Record<string, unknown>;
};

/** Execute one sealed tool call. Shared by initial runs and approved resume. */
async function executeOrchestrationTool(input: OrchestrationToolExecutionInput): Promise<{
  stepSummary: string;
  outputSummary: string;
  stepRefs: Array<{ label: string; ref: string }>;
}> {
  const { call, stepSpecialist, citations, structuredArtifacts } = input;
  let stepSummary = "";
  let outputSummary = "";
  const stepRefs: Array<{ label: string; ref: string }> = [];

  // Cryptographically verify and atomically consume the single-use seal BEFORE
  // running the tool. Any failure propagates to the caller's failure path.
  await consumeSingleUseExecutionSeal({
    seal: input.seal,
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
      } else if (call.tool === "propose_worktree_patch") {
        const parsed = z.object({
          edits: z.array(z.object({
            path: z.string().trim().min(1).max(240),
            newContent: z.string().max(100_000),
          }).strict()).min(1).max(6),
          vitestTarget: z.string().max(240).optional(),
        }).strict().parse(call.args);
        const proposal = await dispatchIsolatedWorktreeProposal(parsed);
        structuredArtifacts.worktreeProposal = {
          workspaceId: proposal.workspaceId,
          modifiedFiles: proposal.modifiedFiles,
          testPassed: proposal.testPassed,
        };
        stepSummary = `Created isolated worktree proposal '${proposal.workspaceId}' with ${proposal.modifiedFiles.length} modified file(s).`;
        outputSummary = `Isolated proposal ${proposal.workspaceId}; main repository was not modified. Tests passed: ${proposal.testPassed}.`;
      } else if (call.tool === "propose_source_publish") {
        const userId = input.userId;
        if (!userId) throw new Error("An authenticated owner is required to publish knowledge.");
        const parsed = z.object({
          collection: z.enum(KNOWLEDGE_COLLECTIONS),
          sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
          title: z.string().trim().min(1).max(240),
          content: z.string().max(80_000).optional(),
          sourceUri: z.string().max(500).optional(),
          sourceOwner: z.string().max(160).optional(),
          license: z.string().max(120).optional(),
          freshnessDays: z.number().int().min(1).max(1825).optional(),
        }).strict().refine((value) => Boolean(value.content?.trim() || value.sourceUri?.trim()), {
          message: "Knowledge content or a source URI is required.",
        }).parse(call.args);
        const outcome = await ingestKnowledgeSource({
          userId,
          ...parsed,
          // Approval executes ingestion only. It must not publish content or
          // mark it verified without a separate explicit public-review decision.
          autoApproveIfClean: false,
        });
        structuredArtifacts.sourcePublication = {
          sourceId: outcome.source.id,
          collection: outcome.source.collection,
          pipelineStage: outcome.source.pipelineStage,
          quarantined: outcome.quarantined,
          deduplicated: outcome.deduplicated,
        };
        stepSummary = `Knowledge source '${outcome.source.title}' was processed through the existing quarantine/scan pipeline.`;
        outputSummary = `Source ${outcome.source.id}: stage=${outcome.source.pipelineStage}, quarantined=${outcome.quarantined}, deduplicated=${outcome.deduplicated}.`;
      } else if (call.tool === "propose_crm_mutation") {
        const userId = input.userId;
        if (!userId) throw new Error("An authenticated owner is required for CRM mutation.");
        const parsed = z.object({
          action: z.literal("create_task"),
          title: z.string().trim().min(1).max(300),
          description: z.string().max(8_000).optional(),
          dueAt: z.string().max(120).optional(),
          priority: z.enum(["low", "medium", "high", "critical"]).optional(),
          linkedContactId: z.string().max(191).optional(),
          linkedProjectId: z.string().max(191).optional(),
        }).strict().parse(call.args);
        const commitment = await createCommitment({
          userId,
          title: parsed.title,
          description: parsed.description,
          dueAt: parsed.dueAt ?? null,
          priority: parsed.priority ?? "medium",
          linkedContactId: parsed.linkedContactId ?? null,
          linkedProjectId: parsed.linkedProjectId ?? null,
          requiresConfirmation: false,
          syncCrmTask: true,
          sourceType: "manual",
        });
        structuredArtifacts.crmMutation = {
          commitmentId: commitment.id,
          taskId: commitment.linkedTaskId,
          stage: commitment.stage,
        };
        stepSummary = `Created owner-approved CRM task and linked accountability commitment '${commitment.id}'.`;
        outputSummary = `CRM task=${commitment.linkedTaskId ?? "not-created"}, commitment=${commitment.id}, stage=${commitment.stage}.`;
      } else if (call.tool === "propose_meeting_commitments") {
        const userId = input.userId;
        if (!userId) throw new Error("An authenticated owner is required for meeting commitments.");
        const parsed = z.object({
          meetingId: z.string().trim().min(1).max(191),
          title: z.string().trim().min(1).max(300),
          description: z.string().max(8_000).optional(),
          dueAt: z.string().max(120).optional(),
          sourceSegmentIds: z.array(z.string().min(1).max(191)).max(20).optional(),
          sourceExcerpt: z.string().max(8_000).optional(),
        }).strict().parse(call.args);
        const meeting = await getMeetingById({ userId, meetingId: parsed.meetingId });
        if (!meeting || !meeting.consentVerified) {
          throw new Error("Meeting not found, not owned, or consent not verified.");
        }
        const meetingSegmentIds = new Set((meeting.segments ?? []).map((segment) => segment.id));
        if ((parsed.sourceSegmentIds ?? []).some((id) => !meetingSegmentIds.has(id))) {
          throw new Error("Meeting source segment does not belong to the authorized meeting.");
        }
        const commitment = await createCommitment({
          userId,
          title: parsed.title,
          description: parsed.description,
          dueAt: parsed.dueAt ?? null,
          meetingId: parsed.meetingId,
          sourceSegmentIds: parsed.sourceSegmentIds ?? [],
          sourceExcerpt: parsed.sourceExcerpt ?? null,
          requiresConfirmation: false,
          syncCrmTask: false,
          sourceType: "meeting_segment",
        });
        structuredArtifacts.meetingCommitment = { commitmentId: commitment.id, meetingId: parsed.meetingId };
        stepSummary = `Created owner-approved meeting commitment '${commitment.id}'.`;
        outputSummary = `Meeting commitment ${commitment.id} linked to ${parsed.meetingId}.`;
      } else if (call.tool === "trigger_external_notification") {
        const userId = input.userId;
        if (!userId) throw new Error("An authenticated owner is required for notifications.");
        const parsed = z.object({
          channel: z.literal("in_app"),
          title: z.string().trim().min(1).max(240),
          message: z.string().trim().min(1).max(4_000),
          link: z.string().max(500).optional(),
        }).strict().parse(call.args);
        if (parsed.link && (!parsed.link.startsWith("/") || parsed.link.startsWith("//"))) {
          throw new Error("Notification links must be local application paths.");
        }
        const notification = await db.notification.create({
          data: {
            userId,
            type: "ai_task",
            title: parsed.title,
            message: parsed.message,
            link: parsed.link ?? "/admin/alamin-ai",
          },
          select: { id: true },
        });
        structuredArtifacts.notification = { id: notification.id, channel: "in_app" };
        stepSummary = `Created an in-app notification '${notification.id}'; no external message was sent.`;
        outputSummary = `In-app notification ${notification.id} created. External delivery is not implemented.`;
      } else if (call.tool === "prepare_external_submission") {
        throw Object.assign(new Error("External submission is not implemented; no external side effect was performed."), {
          code: "EXTERNAL_SIDE_EFFECT_NOT_IMPLEMENTED",
        });
      } else {
        throw new Error(`Unsupported or unimplemented tool '${call.tool}' for specialist '${stepSpecialist.id}'.`);
      }
  return { stepSummary, outputSummary, stepRefs };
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
  if (stopState.halted) {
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
    const liveStop = await isEmergencyStopActive();
    if (liveStop.halted) {
      status = "failed";
      errorDetails = `Halted mid-run by Emergency Stop: ${liveStop.reason ?? "halted by operator"}`;
      break;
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
      const executed = await executeOrchestrationTool({
        ...input,
        call,
        stepSpecialist,
        seal: govEval.seal,
        citations,
        structuredArtifacts,
      });
      stepSummary = executed.stepSummary;
      outputSummary = executed.outputSummary;
      stepRefs.push(...executed.stepRefs);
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

/** Continue planned steps after an approved step without repeating completed work. */
async function continueOrchestrationAfterApproval(input: {
  run: {
    id: string;
    goalSummary: string;
    selectedSpecialists: string;
    maxSteps: number;
    budgetTokens: number;
    tokensUsed: number;
  };
  actorUserId: string;
  checkpoint: OrchestrationCheckpointState;
  completedSet: Set<number>;
  timeline: SafeExecutionStep[];
  citations: RetrievedCitation[];
  structuredArtifacts: Record<string, unknown>;
  startIndex: number;
}) {
  const calls = input.checkpoint.plannedCalls ?? [];
  const selected = JSON.parse(input.run.selectedSpecialists || "[]") as string[];
  const primaryId = selected[0] as SpecialistAgentId | undefined;
  if (!primaryId || !SPECIALIST_REGISTRY[primaryId]) {
    throw new Error("Orchestration run has no valid primary specialist.");
  }
  const signature = (call: PlannedActionCall) =>
    createHash("sha256").update(`${call.specialistOverride ?? primaryId}:${call.tool}:${JSON.stringify(call.args)}`).digest("hex");
  const seen = new Set<string>();
  for (const index of input.checkpoint.completedCallIndices ?? []) {
    const call = calls[index];
    if (call) seen.add(signature(call));
  }

  const startedAt = Date.now();
  let status: "completed" | "awaiting_approval" | "halted_loop" | "failed" = "completed";
  let pendingApproval: Record<string, unknown> | null = null;
  let outputSummary = "";
  let errorDetails: string | null = null;
  let tokensUsed = input.run.tokensUsed;

  for (let index = input.startIndex; index < calls.length; index++) {
    if (input.completedSet.has(index)) continue;
    const call = PlannedActionCallSchema.parse(calls[index]);
    const specialistId = call.specialistOverride ?? primaryId;
    const stepSpecialist = SPECIALIST_REGISTRY[specialistId];
    if (!stepSpecialist) {
      status = "failed";
      errorDetails = `Unknown specialist '${String(specialistId)}'.`;
      break;
    }
    const callSignature = signature(call);
    if (seen.has(callSignature)) {
      status = "halted_loop";
      errorDetails = `Loop detected: repeated invocation of '${call.tool}' with identical arguments.`;
      input.timeline.push({
        id: `step-${index}-loop-resume`,
        requestedTask: input.run.goalSummary,
        agentIdentity: `alaminn-agent/${specialistId}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "blocked",
        durationMs: 1,
        outputSummary: "Halted repeated identical tool call during approved resume.",
        errorDetails,
        approvalRequired: false,
      });
      break;
    }
    seen.add(callSignature);

    const stop = await isEmergencyStopActive();
    if (stop.halted) {
      status = "failed";
      errorDetails = `Halted by Emergency Stop: ${stop.reason ?? "halted by operator"}`;
      break;
    }
    if (Date.now() - startedAt > 25_000) {
      status = "failed";
      errorDetails = "Execution timeout (25000ms) exceeded during approved resume.";
      break;
    }
    if (input.completedSet.size >= input.run.maxSteps) {
      status = "halted_loop";
      errorDetails = `Step budget (${input.run.maxSteps}) exceeded.`;
      break;
    }

    let permission: { requiresApproval: boolean };
    try {
      permission = assertSpecialistToolPermitted(specialistId, call.tool, "private_owner");
    } catch (error) {
      await evaluateAndMintExecutionSeal({
        userId: input.actorUserId,
        specialistId,
        toolName: call.tool,
        trustBoundary: "private_owner",
        args: call.args,
        policyCheck: {
          permitted: false,
          policyCode: (error as { code?: string })?.code ?? "SPECIALIST_TOOL_FORBIDDEN",
          denyReason: error instanceof Error ? error.message : "Forbidden tool.",
        },
        budget: { scopeKey: `orch_resume:${input.run.id}:${index}`, maxSteps: input.run.maxSteps, maxTokens: input.run.budgetTokens },
      }).catch(() => {});
      status = "failed";
      errorDetails = error instanceof Error ? error.message : "Forbidden tool.";
      break;
    }

    const governance = await evaluateAndMintExecutionSeal({
      userId: input.actorUserId,
      specialistId,
      toolName: call.tool,
      trustBoundary: "private_owner",
      args: call.args,
      policyCheck: { permitted: true, requiresOwnerApproval: permission.requiresApproval },
      budget: {
        scopeKey: `orch_resume:${input.run.id}:${index}`,
        maxSteps: input.run.maxSteps,
        maxTokens: input.run.budgetTokens,
        maxCostMicroUsd: 0,
      },
    });
    if (governance.decision === "REQUIRE_APPROVAL") {
      status = "awaiting_approval";
      pendingApproval = {
        callIndex: index,
        specialistId,
        tool: call.tool,
        args: call.args,
        governanceReceiptId: governance.receipt.id,
        governanceReceiptHash: governance.receipt.receiptHash,
        requestedAt: new Date().toISOString(),
      };
      input.timeline.push({
        id: `step-${index}-approval-resume`,
        requestedTask: input.run.goalSummary,
        agentIdentity: `alaminn-agent/${specialistId}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "awaiting_approval",
        durationMs: 1,
        outputSummary: `Paused before high-impact action '${call.tool}' — owner approval required.`,
        errorDetails: null,
        approvalRequired: true,
      });
      outputSummary = `Paused at step ${index + 1} awaiting owner approval.`;
      break;
    }
    if (governance.decision !== "ALLOW" || !governance.seal) {
      status = "failed";
      errorDetails = `Governance ${governance.decision} (${governance.policyCode}): ${governance.rationale}`;
      input.timeline.push({
        id: `step-${index}-gov-deny-resume`,
        requestedTask: input.run.goalSummary,
        agentIdentity: `alaminn-agent/${specialistId}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "blocked",
        durationMs: 1,
        outputSummary: "Blocked by CAGE Governance during approved resume.",
        errorDetails,
        approvalRequired: false,
      });
      break;
    }

    const toolStartedAt = Date.now();
    try {
      const executed = await executeOrchestrationTool({
        userId: input.actorUserId,
        trustBoundary: "private_owner",
        goal: input.run.goalSummary,
        call,
        stepSpecialist,
        seal: governance.seal,
        citations: input.citations,
        structuredArtifacts: input.structuredArtifacts,
      });
      input.completedSet.add(index);
      tokensUsed += Math.min(600, Math.ceil((executed.outputSummary.length + 120) / 3));
      outputSummary = executed.outputSummary;
      input.timeline.push({
        id: `step-${index}-resume`,
        requestedTask: input.run.goalSummary,
        agentIdentity: `alaminn-agent/${specialistId}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: executed.stepRefs,
        executionStatus: "succeeded",
        durationMs: Math.max(1, Date.now() - toolStartedAt),
        outputSummary: executed.stepSummary || executed.outputSummary,
        errorDetails: null,
        approvalRequired: permission.requiresApproval,
      });
      if (tokensUsed > input.run.budgetTokens) {
        status = "failed";
        errorDetails = `Token budget (${input.run.budgetTokens}) exceeded.`;
        break;
      }
    } catch (error) {
      status = "failed";
      errorDetails = error instanceof Error ? error.message : "Tool execution failed.";
      input.timeline.push({
        id: `step-${index}-failed-resume`,
        requestedTask: input.run.goalSummary,
        agentIdentity: `alaminn-agent/${specialistId}`,
        toolSelected: call.tool,
        toolInputSummary: JSON.stringify(call.args).slice(0, 140),
        sourceReferences: [],
        executionStatus: "failed",
        durationMs: Math.max(1, Date.now() - toolStartedAt),
        outputSummary: `Tool '${call.tool}' failed during approved resume.`,
        errorDetails,
        approvalRequired: permission.requiresApproval,
      });
    }
    if (status === "failed") break;
  }

  const allCompleted = calls.every((_, index) => input.completedSet.has(index));
  if (status === "completed" && !allCompleted) {
    status = "failed";
    errorDetails = "Approved resume ended with incomplete planned calls.";
  }
  return db.orchestrationRun.update({
    where: { id: input.run.id },
    data: {
      status,
      stepsCompleted: input.completedSet.size,
      tokensUsed,
      pendingApprovalJson: pendingApproval ? JSON.stringify(pendingApproval) : null,
      checkpointStateJson: JSON.stringify({
        ...input.checkpoint,
        plannedCalls: calls,
        completedCallIndices: Array.from(input.completedSet),
        structuredArtifacts: input.structuredArtifacts,
      }),
      safeTimelineJson: JSON.stringify(input.timeline),
      citationsJson: JSON.stringify(input.citations),
      outputSummary: outputSummary || (status === "completed" ? `Completed ${input.completedSet.size} unique step(s).` : "Orchestration run did not complete."),
      errorDetails,
      completedAt: status === "completed" ? new Date() : null,
    },
  });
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

  const pending = PendingOrchestrationApprovalSchema.parse(JSON.parse(run.pendingApprovalJson));
  const timeline = JSON.parse(run.safeTimelineJson || "[]") as SafeExecutionStep[];
  const checkpoint = JSON.parse(run.checkpointStateJson || "{}") as OrchestrationCheckpointState;
  const plannedCalls = z.array(PlannedActionCallSchema).max(16).parse(checkpoint.plannedCalls ?? []);
  const plannedCall = plannedCalls[pending.callIndex];
  const selectedSpecialists = JSON.parse(run.selectedSpecialists || "[]") as string[];
  const plannedSpecialistId = plannedCall?.specialistOverride ?? selectedSpecialists[0];
  if (
    !plannedCall ||
    plannedSpecialistId !== pending.specialistId ||
    plannedCall.tool !== pending.tool ||
    JSON.stringify(plannedCall.args) !== JSON.stringify(pending.args)
  ) {
    throw new Error("Pending approval does not match the original orchestration plan.");
  }
  const pendingPermission = assertSpecialistToolPermitted(
    pending.specialistId,
    pending.tool,
    "private_owner",
  );
  if (!pendingPermission.requiresApproval) {
    throw new Error("Pending approval is not for an approval-gated tool.");
  }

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

  const resumeStop = await isEmergencyStopActive();
  if (resumeStop.halted) {
    throw Object.assign(new Error(`Emergency Execution Stop active: ${resumeStop.reason ?? "halted by operator"}`), {
      code: "EMERGENCY_STOP_ACTIVE",
    });
  }

  // Approved: mint a human-owner-approved single-use Ed25519 seal. The shared
  // dispatcher consumes it immediately before executing ONLY the pending call.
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
  const resumeStartedAt = Date.now();
  const citations = JSON.parse(run.citationsJson || "[]") as RetrievedCitation[];
  const structuredArtifacts = checkpoint.structuredArtifacts ?? {};
  let executed: Awaited<ReturnType<typeof executeOrchestrationTool>>;
  try {
    executed = await executeOrchestrationTool({
      userId: input.actorUserId,
      trustBoundary: "private_owner",
      goal: run.goalSummary,
      call: { tool: pending.tool, args: pending.args },
      stepSpecialist: SPECIALIST_REGISTRY[pending.specialistId],
      seal: approvedGov.seal,
      citations,
      structuredArtifacts,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool execution failed.";
    timeline.push({
      id: `step-approved-${pending.callIndex}-failed`,
      requestedTask: run.goalSummary,
      agentIdentity: `alaminn-agent/${pending.specialistId}`,
      toolSelected: pending.tool,
      toolInputSummary: JSON.stringify(pending.args).slice(0, 140),
      sourceReferences: [],
      executionStatus: "failed",
      durationMs: Math.max(1, Date.now() - resumeStartedAt),
      outputSummary: `Owner approved '${pending.tool}', but execution failed; it was not marked successful.`,
      errorDetails: message,
      approvalRequired: true,
    });
    await db.orchestrationRun.update({
      where: { id: run.id },
      data: {
        status: "failed",
        pendingApprovalJson: null,
        safeTimelineJson: JSON.stringify(timeline),
        citationsJson: JSON.stringify(citations),
        checkpointStateJson: JSON.stringify({ ...checkpoint, structuredArtifacts }),
        outputSummary: `Approved tool '${pending.tool}' failed.`,
        errorDetails: message,
        completedAt: null,
      },
    }).catch(() => {});
    throw Object.assign(new Error(`Approved tool '${pending.tool}' failed: ${message}`), {
      code: (error as { code?: string })?.code ?? "APPROVED_TOOL_EXECUTION_FAILED",
    });
  }

  const resumedTokensUsed = run.tokensUsed + Math.min(600, Math.ceil((executed.outputSummary.length + 120) / 3));
  const completedSet = new Set<number>(checkpoint.completedCallIndices ?? []);
  if (!completedSet.has(pending.callIndex)) {
    completedSet.add(pending.callIndex);
    timeline.push({
      id: `step-approved-${pending.callIndex}`,
      requestedTask: run.goalSummary,
      agentIdentity: `alaminn-agent/${pending.specialistId}`,
      toolSelected: pending.tool,
      toolInputSummary: JSON.stringify(pending.args).slice(0, 140),
      sourceReferences: executed.stepRefs,
      executionStatus: "succeeded",
      durationMs: Math.max(1, Date.now() - resumeStartedAt),
      outputSummary: executed.outputSummary || `Owner approved and executed '${pending.tool}'.`,
      errorDetails: null,
      approvalRequired: true,
    });
  }

  const hasRemainingCalls = plannedCalls.some((_, index) => !completedSet.has(index));
  if (hasRemainingCalls) {
    return continueOrchestrationAfterApproval({
      run: { ...run, tokensUsed: resumedTokensUsed },
      actorUserId: input.actorUserId,
      checkpoint,
      completedSet,
      timeline,
      citations,
      structuredArtifacts,
      startIndex: pending.callIndex + 1,
    });
  }

  return db.orchestrationRun.update({
    where: { id: run.id },
    data: {
      status: "completed",
      stepsCompleted: completedSet.size,
      tokensUsed: resumedTokensUsed,
      pendingApprovalJson: null,
      checkpointStateJson: JSON.stringify({
        plannedCalls,
        completedCallIndices: Array.from(completedSet),
        structuredArtifacts,
      }),
      safeTimelineJson: JSON.stringify(timeline),
      citationsJson: JSON.stringify(citations),
      outputSummary: `Approved and executed '${pending.tool}' (${completedSet.size} total unique step(s)).`,
      completedAt: new Date(),
    },
  });
}
