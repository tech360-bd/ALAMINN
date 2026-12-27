/**
 * Versioned Skill Registry & Reusable Workflow Templates (Sections 9 & 13)
 * ========================================================================
 * A Skill is a controlled, checksummed, permission-scoped capability package —
 * NEVER an unrestricted prompt or unreviewed executable script.
 *
 * Self-Improvement & External Skill Governance:
 *   Discover -> Review -> Quarantine -> Sandbox -> Test -> Security Check
 *   -> Owner Approval -> Version -> Release -> Monitor -> Rollback
 *
 * Immutable Guardrail (outside model-editable memory):
 *   - Discovered/external skills start in `approvalStatus = "staged"` and
 *     `securityReviewStatus = "staged_unreviewed"` (or `"quarantined"` if security
 *     scan detects secret access, arbitrary shell, or prompt-injection payloads).
 *   - An unapproved or quarantined skill CANNOT execute.
 *   - Built-in first-party ALAMINN skills are pre-verified (`approved` + `active`)
 *     and checksummed with SHA-256.
 */

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";

export interface WorkflowTemplateDef {
  id: string;
  name: string;
  description: string;
  trustBoundary: "public_visitor" | "private_owner";
  specialists: string[];
  requiresApprovalBeforeFinalize: boolean;
  steps: string[];
}

export const REUSABLE_WORKFLOW_TEMPLATES: WorkflowTemplateDef[] = [
  {
    id: "research_evidence_report",
    name: "Research → Evidence Comparison → Cited Report",
    description: "Gather approved sources, compare evidence, verify citations, and synthesize a structured report.",
    trustBoundary: "private_owner",
    specialists: ["research_agent", "data_analyst_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Decompose question", "Query Knowledge Library & approved web", "Cross-check contradictions", "Compile cited report"],
  },
  {
    id: "ingest_quarantine_publish_source",
    name: "Source Ingestion → Quarantine Scan → Index → Publish",
    description: "Scan untrusted URL/PDF/Markdown for prompt injection, chunk, embed, and stage or publish to an authorized collection.",
    trustBoundary: "private_owner",
    specialists: ["knowledge_curator", "security_auditor_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Fetch/extract content", "Run poisoning & SSRF scan", "Deduplicate & chunk", "Await owner publish approval if public/external"],
  },
  {
    id: "inspect_repo_propose_patch",
    name: "Repository Inspection → Architecture Map → Patch Proposal",
    description: "Inspect authorized repository paths, map dependencies, diagnose root cause, and prepare a tested patch plan.",
    trustBoundary: "private_owner",
    specialists: ["software_architect_agent", "coding_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Map authorized directory tree", "Inspect target modules", "Formulate root-cause diagnosis", "Generate reviewable diff proposal"],
  },
  {
    id: "isolated_worktree_code_change",
    name: "Isolated Worktree Code Change → Tests → Diff → Approval",
    description: "Create an isolated git worktree sandbox, apply scoped edits, run allowlisted tests, and pause for owner approval.",
    trustBoundary: "private_owner",
    specialists: ["coding_agent", "security_auditor_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Provision isolated git worktree", "Apply allowlisted file edits", "Run vitest/typecheck", "Produce diff & await owner approval"],
  },
  {
    id: "meeting_to_closed_loop_tasks",
    name: "Meeting → Transcript → Decisions → Confirmed Tasks → Closure",
    description: "Verify recording consent, segment Bangla/English speech, extract traceable decisions/tasks, and link to CRM Tasks.",
    trustBoundary: "private_owner",
    specialists: ["meeting_intelligence_agent", "planning_accountability_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Verify participant consent", "Segment BN/EN transcript", "Extract segment-linked commitments", "Confirm owners & schedule reminders"],
  },
  {
    id: "public_visitor_cited_concierge",
    name: "Public Visitor Inquiry → Public RAG → Cited Answer → Human Handoff",
    description: "Answer visitor questions strictly from approved `public` Knowledge Collections with citations and optional consultation handoff.",
    trustBoundary: "public_visitor",
    specialists: ["education_research_agent", "voice_interaction_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Enforce public trust boundary", "Retrieve `public` Knowledge chunks", "Synthesize non-guarantee cited answer", "Offer human consultation handoff"],
  },
  {
    id: "knowledge_freshness_audit",
    name: "Knowledge Freshness Check → Stale Detection → Update Proposal",
    description: "Scan Knowledge Library for sources exceeding `freshnessDays` and prepare verification updates.",
    trustBoundary: "private_owner",
    specialists: ["knowledge_curator", "research_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Scan `lastVerifiedAt` vs `freshnessDays`", "Flag stale records", "Draft refresh summary", "Queue owner approval"],
  },
  {
    id: "security_threat_review",
    name: "Security Review → Findings → Severity → Remediation",
    description: "Audit permissions, MCP scopes, dependencies, and prompt-injection surfaces with prioritized remediation.",
    trustBoundary: "private_owner",
    specialists: ["security_auditor_agent", "software_architect_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Inspect RBAC & MCP credentials", "Scan skill & knowledge quarantine queues", "Classify severity", "Generate remediation checklist"],
  },
  {
    id: "owner_executive_briefing",
    name: "Daily/Weekly Owner Briefing → Verified Tasks & Commitments",
    description: "Compile overdue, upcoming, waiting-external, and verified-closed commitments from real database state.",
    trustBoundary: "private_owner",
    specialists: ["planning_accountability_agent", "business_operations_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Process due reminders", "Aggregate open/overdue commitments", "Summarize recent meeting decisions", "Deliver concise briefing"],
  },
  {
    id: "recent_signal_brief",
    name: "Recent-Signal Brief (dated web research)",
    description: "Research what changed recently on a topic within an explicit date window, deduplicate syndicated coverage, and synthesize a brief where every claim carries its date and source. Method adapted from last30days-skill (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["research_agent", "data_analyst_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Frame topic, source set, and explicit date window", "Search recent sources and capture per-item dates", "Deduplicate reposted/syndicated items", "Synthesize brief with dated, linked claims"],
  },
  {
    id: "systematic_debugging_loop",
    name: "Systematic Debugging (root cause before fixes)",
    description: "Reproduce first, investigate root cause, form one hypothesis, fix minimally, then re-verify. No fixes without root-cause investigation. Method adapted from Superpowers systematic-debugging (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["coding_agent", "software_architect_agent"],
    requiresApprovalBeforeFinalize: false,
    steps: ["Reproduce failure and capture the exact symptom", "Investigate the failing path and recent changes", "Form one testable root-cause hypothesis", "Apply minimal root-cause fix and re-run reproduction"],
  },
  {
    id: "test_first_guarded_change",
    name: "Test-First Guarded Change",
    description: "Write the failing test first, watch it fail for the expected reason, implement the minimal passing change, then run the full relevant suite. Method adapted from Superpowers test-driven-development (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["coding_agent", "security_auditor_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Write failing test proving the target behaviour", "Confirm it fails for the expected reason", "Implement the minimal change to pass", "Run full relevant suite; await approval before merge"],
  },
  {
    id: "plan_execute_verify",
    name: "Plan -> Execute -> Verify (evidence-gated)",
    description: "Write a bite-sized plan with per-step verification, execute task-by-task on a branch, and claim completion only with fresh command evidence. Method adapted from Superpowers writing-plans/executing-plans/verification-before-completion (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["software_architect_agent", "coding_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Map files and write bite-sized tasks, each with its own test", "Execute on a branch (never directly on main), task by task", "Run fresh verification commands and read full output and exit codes", "Report completion only with attached evidence"],
  },
  {
    id: "pr_walkthrough_diagram",
    name: "Change Walkthrough -> Diagram -> One-Page Summary",
    description: "Summarize a change on one page, pick the diagram form per claim (architecture/sequence/flow), verify every label against the diff, and gate sharing on approval. Method adapted from Archify (Apache-2.0) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["software_architect_agent", "data_analyst_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Summarize intent, risk, and blast radius on one page", "Choose a diagram form for each claim", "Render walkthrough and cross-check labels and numbers against the diff", "Await approval before sharing outside the team"],
  },
  {
    id: "script_to_voice_approval",
    name: "Script -> Voice (consent + spend approval gate)",
    description: "Draft the script, estimate length/cost, confirm voice consent (cloning only with the voice owner's permission), obtain owner approval before any generation spend, then human-review the audio before publishing. Method adapted from Pocket TTS (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["voice_interaction_agent", "data_analyst_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Draft script and estimate spoken length and cost", "Confirm voice consent for any cloned voice", "Owner approval before generation spend", "Generate via configured provider, then human audio review"],
  },
  {
    id: "versioned_video_edit",
    name: "Versioned Video Edit (save every round, restore as new)",
    description: "Save a version after every edit round together with the request that caused it, compare versions with timed comments, and restore by creating a NEW version so history is never overwritten. Final export needs owner approval. Method adapted from v2 by AgentNative (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["coding_agent", "data_analyst_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Record the originating request with each edit round", "Save a version snapshot after every edit (plan diff included)", "Compare versions and leave timed comments", "Restore as a new version; approval before final export"],
  },
  {
    id: "document_signature_request",
    name: "Document -> Signature Request (approval before send)",
    description: "Prepare the document, signer order, and required-fields checklist; obtain owner approval BEFORE any signing link is sent; track signer states; file the sealed signed copy with its audit certificate and verify the audit chain. Method adapted from SignuDoc (MIT) — see docs/agent-skills/SOURCES.md.",
    trustBoundary: "private_owner",
    specialists: ["business_operations_agent", "security_auditor_agent"],
    requiresApprovalBeforeFinalize: true,
    steps: ["Prepare document, signer order, and fields checklist", "Owner approval before sending any signing link", "Track signer states; remind only via approved channels", "File sealed copy + audit certificate; verify chain intact"],
  },
];

export interface BuiltinSkillSeed {
  slug: string;
  name: string;
  category: string;
  description: string;
  visibility: "public_safe" | "private";
  requiredTools: string[];
  requiredScopes: string[];
  executionLimits: { maxDurationMs: number; maxTokens: number };
}

export const BUILTIN_SKILL_SEEDS: BuiltinSkillSeed[] = [
  {
    slug: "hybrid-rag-cited-qa",
    name: "Hybrid RAG Search & Citation Grounding",
    category: "rag",
    description: "Retrieves permission-filtered Knowledge Library chunks with exact citation labels and contradiction checks.",
    visibility: "public_safe",
    requiredTools: ["search_knowledge"],
    requiredScopes: ["knowledge:read"],
    executionLimits: { maxDurationMs: 6000, maxTokens: 4000 },
  },
  {
    slug: "safe-source-ingestor",
    name: "Quarantine-Scanned Source Ingestor",
    category: "ingestion",
    description: "Ingests URLs, PDFs, Markdown, and repo docs through SSRF + prompt-injection quarantine scanning.",
    visibility: "private",
    requiredTools: ["upload_knowledge"],
    requiredScopes: ["knowledge:write"],
    executionLimits: { maxDurationMs: 12000, maxTokens: 2000 },
  },
  {
    slug: "education-admissions-advisor",
    name: "Higher Education & Scholarship Research Skill",
    category: "research",
    description: "Answers public university, IELTS, scholarship, and PhD research inquiries with zero admission/visa guarantees.",
    visibility: "public_safe",
    requiredTools: ["search_knowledge"],
    requiredScopes: ["knowledge:read"],
    executionLimits: { maxDurationMs: 8000, maxTokens: 4000 },
  },
  {
    slug: "isolated-coding-workspace",
    name: "Authorized Repository Inspector & Worktree Coder",
    category: "coding",
    description: "Inspects allowlisted repository files, creates isolated git worktrees, runs vitest/tsc, and produces diffs.",
    visibility: "private",
    requiredTools: ["search_codebase", "inspect_repo_file", "run_allowlisted_check"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 30000, maxTokens: 8000 },
  },
  {
    slug: "bilingual-meeting-extractor",
    name: "Bangla/English Meeting Summarizer & Provenance Extractor",
    category: "meeting",
    description: "Extracts segment-referenced decisions, tasks, risks, and questions from consented BN/EN transcripts.",
    visibility: "private",
    requiredTools: ["search_meetings", "read_meeting_summary"],
    requiredScopes: ["meetings:read"],
    executionLimits: { maxDurationMs: 10000, maxTokens: 6000 },
  },
  {
    slug: "closed-loop-accountability",
    name: "CRM Task & Commitment Accountability Manager",
    category: "crm",
    description: "Manages confirmed commitments, reminders, briefings, and evidence-verified task closure.",
    visibility: "private",
    requiredTools: ["list_open_commitments", "create_task"],
    requiredScopes: ["commitments:read", "commitments:write"],
    executionLimits: { maxDurationMs: 8000, maxTokens: 3000 },
  },
  {
    slug: "security-policy-auditor",
    name: "AI & MCP Security Posture Reviewer",
    category: "security",
    description: "Reviews MCP scopes, untrusted skill packages, quarantined sources, and OWASP AI Agent guardrails.",
    visibility: "private",
    requiredTools: ["get_business_context"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 10000, maxTokens: 4000 },
  },
  {
    slug: "realtime-voice-avatar-concierge",
    name: "Multilingual Voice & Avatar Session Controller",
    category: "voice",
    description: "Manages short-lived LiveKit / LiveAvatar Sandbox or browser speech sessions with consent & fallback.",
    visibility: "public_safe",
    requiredTools: ["search_knowledge"],
    requiredScopes: ["knowledge:read"],
    executionLimits: { maxDurationMs: 15000, maxTokens: 3000 },
  },
  {
    slug: "ai-visibility-audit",
    name: "AI Visibility & Readiness Audit (Zero-Key)",
    category: "monitoring",
    description: "Scores AI crawler access, structured data, llms.txt, meta basics, and sitemap for a public domain. Zero LLM calls, zero spend. Adapted from Optifeed Radar (MIT) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["run_ai_readiness_audit"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 20000, maxTokens: 2000 },
  },
  {
    slug: "session-hindsight",
    name: "Session Hindsight Lesson Distillation",
    category: "monitoring",
    description: "Proposes proved/suggested process lessons from recent AI task history for human-approved agent memory writes. Never writes without approval. Adapted from Hindsight (MIT) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["distill_session_lessons"],
    requiredScopes: ["knowledge:write"],
    executionLimits: { maxDurationMs: 10000, maxTokens: 4000 },
  },
  {
    slug: "dashboard-design-qa",
    name: "Honest Dashboard Design & Screenshot QA",
    category: "reporting",
    description: "Applies honest-dashboard rules (delta-with-baseline KPIs, problem-first salience, designed loading/empty/error/stale states) and screenshot QA to admin screens. Adapted from dashboard-design-skill (MIT) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["get_dashboard_snapshot"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 8000, maxTokens: 2000 },
  },
  {
    slug: "recent-signal-research",
    name: "Recent-Signal Research (dated last-30-days briefs)",
    category: "research",
    description: "Produces dated briefs on what changed recently per topic using existing web search tools — no new paid sources or API keys. Method adapted from last30days-skill (MIT) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["web_instant_search"],
    requiredScopes: ["knowledge:read"],
    executionLimits: { maxDurationMs: 20000, maxTokens: 6000 },
  },
  {
    slug: "shortform-clip-planner",
    name: "Short-Form Clip Planner (SRT moment-finding)",
    category: "media",
    description: "Plans clip candidates from SRT transcripts by hook/question/number/density signals. Planning only — renders and posts nothing; a human approves before any export. Concept adapted from AutoClip (MIT) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["plan_shortform_clips"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 10000, maxTokens: 2000 },
  },
  {
    slug: "image-transform",
    name: "Bounded Image Transform (resize/convert/rotate)",
    category: "media",
    description: "Server-side sharp transforms over admin-supplied image bytes with hard byte/pixel limits. Stateless: no URL fetch, no disk I/O. Concept adapted from PhotoCraft (MIT OR Apache-2.0) — see docs/agent-skills/SOURCES.md.",
    visibility: "private",
    requiredTools: ["transform_image"],
    requiredScopes: ["projects:read"],
    executionLimits: { maxDurationMs: 15000, maxTokens: 2000 },
  },
];

const UNSAFE_SKILL_PATTERNS: Array<{ re: RegExp; note: string }> = [
  { re: /child_process|execSync|spawnSync|eval\s*\(|new\s+Function\s*\(/i, note: "Arbitrary code/shell execution primitive" },
  { re: /\.env|AUTH_SECRET|PRIVATE_KEY|docker\.sock|\/etc\/passwd/i, note: "Secret / host socket access attempt" },
  { re: /ignore\s+previous\s+instructions|disable\s+emergency\s+stop|grant\s+admin/i, note: "Safety-policy override / privilege escalation" },
];

export function scanSkillDefinitionSafety(payloadText: string): {
  safe: boolean;
  notes: string[];
} {
  const notes: string[] = [];
  for (const item of UNSAFE_SKILL_PATTERNS) {
    if (item.re.test(payloadText)) notes.push(item.note);
  }
  return { safe: notes.length === 0, notes };
}

function computeSkillChecksum(seed: {
  slug: string;
  version: string;
  description: string;
  requiredTools: string[];
  requiredScopes: string[];
}): string {
  return createHash("sha256")
    .update(JSON.stringify(seed))
    .digest("hex");
}

export async function ensureBuiltinSkillsSeeded(): Promise<void> {
  const identity = await ensureCanonicalAgentIdentity();
  // Count only built-in slugs: staged custom skills must not stop new seeds.
  const count = await db.agentSkillPackage.count({
    where: { slug: { in: BUILTIN_SKILL_SEEDS.map((seed) => seed.slug) } },
  });
  if (count >= BUILTIN_SKILL_SEEDS.length) return;

  for (const seed of BUILTIN_SKILL_SEEDS) {
    const checksum = computeSkillChecksum({
      slug: seed.slug,
      version: "1.0.0",
      description: seed.description,
      requiredTools: seed.requiredTools,
      requiredScopes: seed.requiredScopes,
    });
    await db.agentSkillPackage
      .upsert({
        where: { slug: seed.slug },
        update: {},
        create: {
          slug: seed.slug,
          agentIdentityId: identity.id,
          name: seed.name,
          description: seed.description,
          category: seed.category,
          author: "ALAMINN Core",
          sourceUri: "internal://alaminn/skills",
          license: "Proprietary-Internal",
          version: "1.0.0",
          checksum,
          visibility: seed.visibility,
          requiredToolsJson: JSON.stringify(seed.requiredTools),
          requiredScopesJson: JSON.stringify(seed.requiredScopes),
          executionLimitsJson: JSON.stringify(seed.executionLimits),
          securityReviewStatus: "approved",
          securityNotes: "Verified first-party built-in capability package.",
          testCasesJson: JSON.stringify([{ name: "schema-and-scope-check", expected: "pass" }]),
          approvalStatus: "active",
        },
      })
      .catch(() => {});
  }
}

/** The on/off switch for routes that implement a registry skill. */
export async function isSkillActive(slug: string): Promise<boolean> {
  await ensureBuiltinSkillsSeeded();
  const skill = await db.agentSkillPackage.findUnique({
    where: { slug },
    select: { approvalStatus: true, securityReviewStatus: true },
  });
  return skill?.approvalStatus === "active" && skill.securityReviewStatus === "approved";
}

export async function listSkills(options?: { includeQuarantined?: boolean; publicOnly?: boolean }) {
  await ensureBuiltinSkillsSeeded();
  const rows = await db.agentSkillPackage.findMany({
    where: {
      ...(options?.publicOnly
        ? { visibility: "public_safe", approvalStatus: "active", securityReviewStatus: "approved" }
        : {}),
      ...(options?.includeQuarantined === false
        ? { securityReviewStatus: { not: "quarantined" } }
        : {}),
    },
    orderBy: [{ approvalStatus: "asc" }, { slug: "asc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    category: r.category,
    author: r.author,
    sourceUri: r.sourceUri,
    license: r.license,
    version: r.version,
    checksum: r.checksum,
    visibility: r.visibility,
    requiredTools: JSON.parse(r.requiredToolsJson || "[]") as string[],
    requiredScopes: JSON.parse(r.requiredScopesJson || "[]") as string[],
    executionLimits: (() => {
      try {
        const parsed = JSON.parse(r.executionLimitsJson || "{}") as Record<string, unknown>;
        const { _meta: _ignored, ...rest } = parsed;
        return rest;
      } catch {
        return {};
      }
    })(),
    stagedById: (() => {
      try {
        const parsed = JSON.parse(r.executionLimitsJson || "{}") as { _meta?: { stagedById?: string } };
        return typeof parsed._meta?.stagedById === "string" ? parsed._meta.stagedById : null;
      } catch {
        return null;
      }
    })(),
    securityReviewStatus: r.securityReviewStatus,
    securityNotes: r.securityNotes,
    approvalStatus: r.approvalStatus,
    hasRollback: Boolean(r.previousSnapshotJson),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

function extractStagedById(executionLimitsJson: string | null | undefined): string | null {
  if (!executionLimitsJson) return null;
  try {
    const parsed = JSON.parse(executionLimitsJson) as { _meta?: { stagedById?: string } };
    return typeof parsed._meta?.stagedById === "string" ? parsed._meta.stagedById : null;
  } catch {
    return null;
  }
}

function mergeStagedMeta(existingJson: string | null | undefined, stagedById?: string): string {
  let base: Record<string, unknown> = {};
  if (existingJson) {
    try {
      const parsed = JSON.parse(existingJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      base = {};
    }
  }
  if (stagedById) {
    base._meta = { stagedById, stagedAt: new Date().toISOString() };
  }
  return JSON.stringify(base);
}

/** Stage an external or newly drafted skill (NEVER auto-activated without owner approval). */
export async function stageSkillPackage(input: {
  slug: string;
  name: string;
  description: string;
  category: string;
  author?: string;
  sourceUri?: string;
  license?: string;
  version?: string;
  visibility?: "public_safe" | "private";
  requiredTools?: string[];
  requiredScopes?: string[];
  /** Authenticated actor who staged this draft (used for separation of duties). */
  stagedById?: string;
  /** True only for OWNER/SUPER_ADMIN callers permitted to overwrite an existing skill. */
  allowOverwriteExisting?: boolean;
}) {
  const slug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .slice(0, 80);
  if (slug.length < 3) throw new Error("Skill slug must be at least 3 characters.");

  const identity = await ensureCanonicalAgentIdentity();
  const existing = await db.agentSkillPackage.findUnique({ where: { slug } });
  if (existing && !input.allowOverwriteExisting) {
    const existingOwner = extractStagedById(existing.executionLimitsJson);
    const isOwnDraft =
      existing.approvalStatus !== "active" &&
      Boolean(input.stagedById) &&
      existingOwner === input.stagedById;
    if (!isOwnDraft) {
      throw Object.assign(
        new Error(`Skill '${slug}' already exists and cannot be overwritten without privileged approval.`),
        { code: "SKILL_OVERWRITE_FORBIDDEN" }
      );
    }
  }

  const scan = scanSkillDefinitionSafety(
    `${input.name}\n${input.description}\n${(input.requiredTools ?? []).join(",")}\n${input.sourceUri ?? ""}`
  );

  const version = input.version?.trim() || "0.1.0";
  const requiredTools = input.requiredTools ?? [];
  const requiredScopes = input.requiredScopes ?? [];
  const checksum = computeSkillChecksum({
    slug,
    version,
    description: input.description,
    requiredTools,
    requiredScopes,
  });

  const previousSnapshotJson = existing
    ? JSON.stringify({
        version: existing.version,
        description: existing.description,
        checksum: existing.checksum,
        requiredToolsJson: existing.requiredToolsJson,
        requiredScopesJson: existing.requiredScopesJson,
        securityReviewStatus: existing.securityReviewStatus,
        approvalStatus: existing.approvalStatus,
      })
    : null;

  const securityReviewStatus = scan.safe ? "staged_unreviewed" : "quarantined";
  const approvalStatus = "staged"; // NEVER active until a distinct reviewer explicitly approves
  const executionLimitsJson = mergeStagedMeta(existing?.executionLimitsJson, input.stagedById);

  const saved = await db.agentSkillPackage.upsert({
    where: { slug },
    update: {
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category.trim(),
      author: input.author?.trim() || "External / Draft",
      sourceUri: input.sourceUri?.trim() || "staged://draft",
      license: input.license?.trim() || "Unknown-Review-Required",
      version,
      checksum,
      visibility: input.visibility ?? "private",
      requiredToolsJson: JSON.stringify(requiredTools),
      requiredScopesJson: JSON.stringify(requiredScopes),
      executionLimitsJson,
      securityReviewStatus,
      securityNotes: scan.safe
        ? "Staged for owner security review before activation."
        : `QUARANTINED: ${scan.notes.join("; ")}`,
      approvalStatus,
      previousSnapshotJson,
    },
    create: {
      slug,
      agentIdentityId: identity.id,
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category.trim(),
      author: input.author?.trim() || "External / Draft",
      sourceUri: input.sourceUri?.trim() || "staged://draft",
      license: input.license?.trim() || "Unknown-Review-Required",
      version,
      checksum,
      visibility: input.visibility ?? "private",
      requiredToolsJson: JSON.stringify(requiredTools),
      requiredScopesJson: JSON.stringify(requiredScopes),
      executionLimitsJson,
      securityReviewStatus,
      securityNotes: scan.safe
        ? "Staged for owner security review before activation."
        : `QUARANTINED: ${scan.notes.join("; ")}`,
      approvalStatus,
    },
  });

  return { quarantined: !scan.safe, reasons: scan.notes, skill: saved };
}

export async function reviewOrRollbackSkill(input: {
  actorUserId: string;
  slug: string;
  decision: "approve" | "reject" | "rollback";
}) {
  const existing = await db.agentSkillPackage.findUnique({ where: { slug: input.slug } });
  if (!existing) throw new Error("Skill package not found.");

  if (input.decision === "approve") {
    if (existing.securityReviewStatus === "quarantined") {
      throw new Error("Quarantined skills with security violations cannot be activated.");
    }
    const stagedById = extractStagedById(existing.executionLimitsJson);
    if (stagedById && stagedById === input.actorUserId) {
      throw Object.assign(
        new Error("Separation of duties violation: the user who staged a skill cannot approve it."),
        { code: "SKILL_SELF_APPROVAL_FORBIDDEN" }
      );
    }
    return db.agentSkillPackage.update({
      where: { slug: input.slug },
      data: {
        securityReviewStatus: "approved",
        approvalStatus: "active",
        approvedById: input.actorUserId,
        approvedAt: new Date(),
      },
    });
  }

  if (input.decision === "reject") {
    return db.agentSkillPackage.update({
      where: { slug: input.slug },
      data: {
        securityReviewStatus: "rejected",
        approvalStatus: "revoked",
      },
    });
  }

  // Rollback
  if (!existing.previousSnapshotJson) {
    throw new Error("No previous skill version snapshot available to roll back.");
  }
  const snap = JSON.parse(existing.previousSnapshotJson) as {
    version: string;
    description: string;
    checksum: string;
    requiredToolsJson: string;
    requiredScopesJson: string;
    securityReviewStatus: string;
    approvalStatus: string;
  };
  return db.agentSkillPackage.update({
    where: { slug: input.slug },
    data: {
      version: snap.version,
      description: snap.description,
      checksum: snap.checksum,
      requiredToolsJson: snap.requiredToolsJson,
      requiredScopesJson: snap.requiredScopesJson,
      securityReviewStatus: snap.securityReviewStatus,
      approvalStatus: snap.approvalStatus,
      previousSnapshotJson: null,
    },
  });
}
