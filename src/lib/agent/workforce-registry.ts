/**
 * AI Workforce registry — the fixed 25-specialist roster for the ALAMINN
 * Executive Operating System.
 * -----------------------------------------------------------------
 * The registry is the single source of truth for:
 *   - who exists (id / name / domain)
 *   - what each agent is responsible for
 *   - which durable workflow key generates its drafts
 *   - its declared tools, knowledge scope, permission boundary,
 *     escalation rule and approval requirement
 *
 * Rules:
 *  - ids are stable and historic: plans persisted before this registry
 *    existed must still validate, so existing ids are kept verbatim.
 *  - NO agent in this registry may publish, send, message, enroll,
 *    spend, schedule, change records or take any external action.
 *    Every output is a private, approval-gated draft.
 *  - Domain order is the contract order used across the Command Center.
 */

export const WORKFORCE_DOMAINS = [
  "Executive Office",
  "Sales",
  "Marketing",
  "Operations",
  "Technology",
  "Intelligence",
] as const;

export type WorkforceDomain = (typeof WORKFORCE_DOMAINS)[number];

export interface WorkforceAgentSpec {
  /** Stable machine id used in persisted plans. Never reuse an id for a different role. */
  id: string;
  /** Display name shown in the Workforce UI. */
  name: string;
  domain: WorkforceDomain;
  /** One-line responsibility statement. */
  responsibility: string;
  /** Durable workflow key whose prompt governs this draft. */
  workflow: string;
  /** Declared tool capabilities. All are read-only or private-draft actions. */
  tools: readonly string[];
  /** Which knowledge the agent may ground itself in. */
  knowledgeScope: string;
  /** Permission boundary — what the agent must never do. */
  permissionBoundary: string;
  /** What triggers escalation to the owner. */
  escalation: string;
  /** Always true. Results are drafts and require human review. */
  approvalRequired: boolean;
}

export const WORKFORCE_REGISTRY: readonly WorkforceAgentSpec[] = [
  // ── Executive Office ────────────────────────────────────────────────────
  {
    id: "chief-of-staff",
    name: "Chief of Staff",
    domain: "Executive Office",
    responsibility: "Prepare executive briefings, decision packets and owner-ready summaries.",
    workflow: "growth-chief-of-staff",
    tools: ["knowledge.read", "draft.write", "escalation.flag"],
    knowledgeScope: "Owner's private memory, plan history, system metrics.",
    permissionBoundary: "Never publishes, sends, spends or changes records. Drafts only; the owner approves.",
    escalation: "Escalate when a decision needs owner input, when the brief references missing data, or when an action exceeds draft scope.",
    approvalRequired: true,
  },
  {
    id: "executive-communications",
    name: "Executive Communications",
    domain: "Executive Office",
    responsibility: "Draft on-message executive communications for human review.",
    workflow: "growth-executive-communications",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Brand voice references, prior executive copy, supplied fact sheets.",
    permissionBoundary: "Never publishes, sends or schedules. Drafts only.",
    escalation: "Escalate on any factual claim that cannot be grounded in supplied material or internal records.",
    approvalRequired: true,
  },
  {
    id: "decision-brief",
    name: "Decision Briefing",
    domain: "Executive Office",
    responsibility: "Compile decision packets: options, trade-offs, recommendations and risks.",
    workflow: "growth-decision-brief",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Owner's decisions, system metrics, supplier/partnership facts.",
    permissionBoundary: "Never approves, authorizes or commits on the owner's behalf. Drafts only.",
    escalation: "Escalate when the brief touches spending, legal terms or external commitments.",
    approvalRequired: true,
  },
  {
    id: "meeting-intelligence",
    name: "Meeting Intelligence",
    domain: "Executive Office",
    responsibility: "Turn meeting notes and context into decisions, action items and follow-ups.",
    workflow: "growth-meeting-intelligence",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Meeting transcripts/notes supplied by the owner, prior commitments.",
    permissionBoundary: "Never sends meeting notes, invitations or follow-ups externally. Drafts only.",
    escalation: "Escalate when attendees or client commitments are at risk.",
    approvalRequired: true,
  },
  // ── Sales ───────────────────────────────────────────────────────────────
  {
    id: "crm",
    name: "CRM & Sales",
    domain: "Sales",
    responsibility: "Draft lead/customer journeys, follow-ups and pipeline recommendations.",
    workflow: "growth-crm-journey",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "CRM contacts, inquiries, opportunities — read-only.",
    permissionBoundary: "Never creates, modifies, merges, messages or enriches CRM records. Drafts only.",
    escalation: "Escalate on a high-value opportunity that needs owner judgement.",
    approvalRequired: true,
  },
  {
    id: "sales-development",
    name: "Sales Development",
    domain: "Sales",
    responsibility: "Draft outreach plans, talk tracks and follow-up sequences for human review.",
    workflow: "growth-sales-development",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "CRM contacts — read-only, supplied customer context.",
    permissionBoundary: "Never sends, schedules or enrolls anyone. Drafts only.",
    escalation: "Escalate when a draft depends on unverified contact facts.",
    approvalRequired: true,
  },
  {
    id: "partnership-deals",
    name: "Partnership & Deals",
    domain: "Sales",
    responsibility: "Draft partnership proposals, terms briefs and mutual-value cases.",
    workflow: "growth-partnership-deals",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Partnership history, opportunity/CRM facts — read-only.",
    permissionBoundary: "Never commits terms, prices or commitments. Drafts only.",
    escalation: "Escalate on terms, pricing or legal commitments.",
    approvalRequired: true,
  },
  {
    id: "proposal-writer",
    name: "Proposal Writer",
    domain: "Sales",
    responsibility: "Draft client/partnership proposals with executive summary, scope, governance and next steps.",
    workflow: "growth-proposal-writer",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Supplied facts, opportunity/CRM facts — read-only.",
    permissionBoundary: "Never sends, submits, signs or commits. Drafts only.",
    escalation: "Escalate on any pricing, legal or delivery commitment not supplied by the owner.",
    approvalRequired: true,
  },
  // ── Marketing ───────────────────────────────────────────────────────────
  {
    id: "strategy",
    name: "Marketing Strategy",
    domain: "Marketing",
    responsibility: "Draft growth strategies, positioning and channel plans.",
    workflow: "growth-marketing-strategy",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Owner's goals, market facts supplied to the planner.",
    permissionBoundary: "Never publishes or claims campaign results. Drafts only.",
    escalation: "Escalate when a strategy depends on data that is unavailable.",
    approvalRequired: true,
  },
  {
    id: "seo",
    name: "SEO Content",
    domain: "Marketing",
    responsibility: "Draft evidence-based SEO briefs and content opportunities.",
    workflow: "growth-seo-content",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "SEO audits, AEO reports, articles — read-only.",
    permissionBoundary: "Never changes production pages or claims keyword/rank data. Drafts only.",
    escalation: "Escalate when ranking, traffic or index claims cannot be verified.",
    approvalRequired: true,
  },
  {
    id: "content",
    name: "Content Production",
    domain: "Marketing",
    responsibility: "Draft original editorial briefs and private content.",
    workflow: "growth-content-production",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Supplied sources and articles — read-only.",
    permissionBoundary: "Never publishes. Drafts only.",
    escalation: "Escalate on claims that cannot be grounded in supplied material.",
    approvalRequired: true,
  },
  {
    id: "social",
    name: "Social Media",
    domain: "Marketing",
    responsibility: "Draft platform-adapted social content and schedules.",
    workflow: "growth-social-campaign",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Social accounts, content and prior posts — read-only.",
    permissionBoundary: "Never publishes, uploads or schedules. Drafts only.",
    escalation: "Escalate when a draft would misrepresent an account.",
    approvalRequired: true,
  },
  {
    id: "email",
    name: "Email Marketing",
    domain: "Marketing",
    responsibility: "Draft consent-aware campaign plans and copy.",
    workflow: "growth-email-campaign",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Subscribers, campaigns — read-only; never reads unsubscribed or suppressed users.",
    permissionBoundary: "Never sends email or enrolls recipients. Drafts only.",
    escalation: "Escalate on anything touching unsubscribed, suppressed or unverified recipients.",
    approvalRequired: true,
  },
  {
    id: "analytics",
    name: "Analytics & Measurement",
    domain: "Marketing",
    responsibility: "Define KPIs, sources, formulas and reporting cadence.",
    workflow: "growth-analytics-plan",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Analytics events, KPI definitions — read-only.",
    permissionBoundary: "Never invents baselines or claims results. Drafts only.",
    escalation: "Escalate when the measurement plan needs unavailable or absent data.",
    approvalRequired: true,
  },
  // ── Operations ──────────────────────────────────────────────────────────
  {
    id: "operations-audit",
    name: "Operations Audit",
    domain: "Operations",
    responsibility: "Audit operations, document gaps and prioritize recommendations.",
    workflow: "growth-operations-audit",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Operations records, health, run logs — read-only.",
    permissionBoundary: "Never changes configurations, deployments or records. Drafts only.",
    escalation: "Escalate on findings that exceed the owner's authority to fix.",
    approvalRequired: true,
  },
  {
    id: "workflow-automation",
    name: "Workflow Automation",
    domain: "Operations",
    responsibility: "Draft automation plans, rules and sequences for human review.",
    workflow: "growth-workflow-automation",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Automation rules, sequences, run logs — read-only.",
    permissionBoundary: "Never activates or modifies automation rules. Drafts only.",
    escalation: "Escalate on rules with external-effect actions (spend, send, enroll).",
    approvalRequired: true,
  },
  {
    id: "knowledge-ops",
    name: "Knowledge & Research Library",
    domain: "Operations",
    responsibility: "Curate private knowledge, synthesize evidence and prepare research indexes.",
    workflow: "growth-knowledge-ops",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Owner-saved memories, documents, research — read-only.",
    permissionBoundary: "Never publishes or exfiltrates knowledge. Drafts only.",
    escalation: "Escalate when a request asks for knowledge outside the owner's scope.",
    approvalRequired: true,
  },
  {
    id: "qa",
    name: "Quality Assurance",
    domain: "Operations",
    responsibility: "Review plans and deliverables for accuracy, consent and approval risks.",
    workflow: "growth-quality-review",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Approved plans and dependency deliverables.",
    permissionBoundary: "Never approves, blocks or takes action. Drafts only.",
    escalation: "Escalate on any unsupported claim, privacy risk or missing consent.",
    approvalRequired: true,
  },
  // ── Technology ──────────────────────────────────────────────────────────
  {
    id: "engineering-ai",
    name: "Engineering & AI Systems",
    domain: "Technology",
    responsibility: "Draft engineering plans, AI system checks and technical briefs.",
    workflow: "growth-engineering-ai",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "System health, AI provider config, architecture notes — read-only.",
    permissionBoundary: "Never deploys, changes providers or touches live systems. Drafts only.",
    escalation: "Escalate on errors that need engineering action or ownership.",
    approvalRequired: true,
  },
  {
    id: "security-compliance",
    name: "Security & Compliance",
    domain: "Technology",
    responsibility: "Review access, permissions and governance exposure.",
    workflow: "growth-security-compliance",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "RBAC registry, audit events — read-only.",
    permissionBoundary: "Never grants permissions or bypasses controls. Drafts only.",
    escalation: "Escalate on any permission boundary violation or missing control.",
    approvalRequired: true,
  },
  {
    id: "infrastructure",
    name: "Infrastructure & DevOps",
    domain: "Technology",
    responsibility: "Draft infrastructure readiness and operations checklists.",
    workflow: "growth-infrastructure",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Health records, system status — read-only.",
    permissionBoundary: "Never starts services or changes deployment. Drafts only.",
    escalation: "Escalate on down or degraded system health.",
    approvalRequired: true,
  },
  // ── Intelligence ────────────────────────────────────────────────────────
  {
    id: "research",
    name: "Market & Competitor Research",
    domain: "Intelligence",
    responsibility: "Research plan, evidence analysis and competitor briefs.",
    workflow: "growth-market-research",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Supplied research evidence; public sources — read-only.",
    permissionBoundary: "Never fabricates sources, ranks or market metrics. Drafts only.",
    escalation: "Escalate when evidence is absent or cannot be verified.",
    approvalRequired: true,
  },
  {
    id: "competitive-intel",
    name: "Competitive Intelligence",
    domain: "Intelligence",
    responsibility: "Draft competitive positioning and threat briefs.",
    workflow: "growth-competitive-intel",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Supplied competitive facts — read-only.",
    permissionBoundary: "Never contacts competitors or claims verified facts not in supplied evidence. Drafts only.",
    escalation: "Escalate when a claim cannot be grounded in supplied evidence.",
    approvalRequired: true,
  },
  {
    id: "higher-study-research",
    name: "Higher Study Research",
    domain: "Intelligence",
    responsibility: "Draft university, programme and scholarship research briefs.",
    workflow: "growth-higher-study-research",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Higher Study records — read-only.",
    permissionBoundary: "Never invents admissions, rankings or funding. Drafts only.",
    escalation: "Escalate on any claim that cannot be grounded in higher-study records or supplied sources.",
    approvalRequired: true,
  },
  {
    id: "intelligence-brief",
    name: "Intelligence Synthesis",
    domain: "Intelligence",
    responsibility: "Synthesize cross-domain evidence into owner-ready intelligence briefs.",
    workflow: "growth-intelligence-brief",
    tools: ["knowledge.read", "draft.write"],
    knowledgeScope: "Cross-domain evidence — read-only.",
    permissionBoundary: "Never sends or publishes briefs. Drafts only.",
    escalation: "Escalate when the evidence is incomplete or conflicting.",
    approvalRequired: true,
  },
] as const satisfies readonly WorkforceAgentSpec[];

export const WORKFORCE_AGENT_MAP: Record<string, WorkforceAgentSpec> = Object.fromEntries(
  WORKFORCE_REGISTRY.map((agent) => [agent.id, agent])
);

/** Legacy shape consumed by the planner and plan detail endpoints. */
export const WORKFORCE_SPECIALISTS: Record<string, { name: string; workflow: string }> = Object.fromEntries(
  WORKFORCE_REGISTRY.map((agent) => [agent.id, { name: agent.name, workflow: agent.workflow }])
);

/** Ids of every registered agent — used by the plan schema. */
export const WORKFORCE_AGENT_IDS = WORKFORCE_REGISTRY.map((agent) => agent.id) as [string, ...string[]];

export const WORKFORCE_DOMAIN_ORDER = WORKFORCE_DOMAINS;

export function getWorkforceAgent(id: string): WorkforceAgentSpec | undefined {
  return WORKFORCE_AGENT_MAP[id];
}

/** Strict validation helpers for persisted plan drafts. */
export function isKnownWorkforceAgent(id: string): boolean {
  return Object.hasOwn(WORKFORCE_AGENT_MAP, id);
}

/** Human-readable, domain-grouped list for planner prompts and UI. */
export function workforceRosterSummary() {
  return WORKFORCE_DOMAINS.map((domain) => ({
    domain,
    agents: WORKFORCE_REGISTRY.filter((agent) => agent.domain === domain).map((agent) => ({
      id: agent.id,
      name: agent.name,
      responsibility: agent.responsibility,
      workflow: agent.workflow,
    })),
  }));
}

/** Ensure the registry stays exactly 25 agents — the Command Center surfaces this as a health metric. */
export function assertWorkforceRegistry() {
  if (WORKFORCE_REGISTRY.length !== 25) {
    throw new Error(`Workforce registry must contain exactly 25 agents, found ${WORKFORCE_REGISTRY.length}.`);
  }
  const ids = new Set<string>();
  for (const agent of WORKFORCE_REGISTRY) {
    if (ids.has(agent.id)) throw new Error(`Duplicate workforce agent id: ${agent.id}`);
    ids.add(agent.id);
    if (!/^growth-[a-z0-9-]+$/.test(agent.workflow)) throw new Error(`Invalid workflow for ${agent.id}`);
    if (typeof agent.responsibility !== "string" || agent.responsibility.length < 10) throw new Error(`Missing responsibility for ${agent.id}`);
    if (!agent.permissionBoundary) throw new Error(`Missing permission boundary for ${agent.id}`);
  }
  return true;
}
