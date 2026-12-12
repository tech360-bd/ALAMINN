/**
 * Public content for `/intelligence`.
 *
 * The rule this module enforces: **the public site may describe intent, but it
 * may only claim availability from the database.** So the static copy here is
 * about what the platform is for; anything that reads as "we can do this today"
 * is fetched live and rendered from recorded status.
 *
 * A capability that is NOT_CONFIGURED appears on the public page as
 * "in development" with no feature checklist, because a visitor reading a
 * checklist reasonably infers the boxes are ticked.
 */

import { db } from "@/lib/db";
import { publicSummary } from "./capability-status";

export const GRID = {
  name: "ALAMINN Intelligence Grid",
  tagline: "One intelligence infrastructure. Many capabilities. Human-controlled execution.",
  domain: "alaminn.info",
} as const;

export const PUBLIC_SECTIONS = [
  { href: "/intelligence", label: "Overview" },
  { href: "/intelligence/capabilities", label: "Capabilities" },
  { href: "/intelligence/services", label: "Services" },
  { href: "/intelligence/solutions", label: "Solutions" },
  { href: "/intelligence/how-it-works", label: "How it works" },
  { href: "/intelligence/security", label: "Security" },
  { href: "/intelligence/documentation", label: "Documentation" },
  { href: "/intelligence/contact", label: "Contact" },
] as const;

/**
 * The eight principles the platform is built to.
 *
 * Each states a constraint the code actually enforces, not an aspiration. If a
 * principle here stops being true in the code, it should be removed from this
 * list rather than quietly kept for tone.
 */
export const PRINCIPLES = [
  {
    title: "Nothing is advertised before it is tested",
    body: "A capability appears as available only when a provider is configured and a real test has passed. Configuration alone is never treated as proof.",
  },
  {
    title: "Work is reviewed before it runs",
    body: "Tasks are planned, then parked for approval, then queued. A task cannot complete because an agent replied; its outputs are validated first.",
  },
  {
    title: "Execution is separated from the public site",
    body: "The public pages serve content. They never call a model, run code or touch a workflow directly. Execution happens behind an authenticated boundary.",
  },
  {
    title: "The administrator sees the whole picture",
    body: "Provider health, capability status, task history and blockers are visible in one private console, including the things that are not working.",
  },
  {
    title: "Irreversible actions stop for a human",
    body: "Sending, publishing or deleting is never retried automatically. An interrupted irreversible step waits for a decision rather than guessing.",
  },
  {
    title: "Generated code does not run on this host",
    body: "Code execution is disabled because the host cannot enforce container isolation. The gap is reported rather than worked around.",
  },
  {
    title: "Secrets stay on the server",
    body: "No model key reaches the browser. The console shows which credential is loaded, never its value.",
  },
  {
    title: "A refusal is reported as a refusal",
    body: "When something is blocked, the reason is written down. A status that reads green without a health check behind it is treated as a defect.",
  },
] as const;

export type PublicCapability = {
  key: string;
  label: string;
  category: string;
  description: string;
  /** Derived status, so the page can group honestly. */
  status: string;
  available: boolean;
};

/**
 * Read the capability matrix for public display.
 *
 * Returns only capabilities an operator has marked `publiclyListed`. Everything
 * else stays internal. A database failure returns an empty list with
 * `degraded: true` rather than a hardcoded fallback list, because a fallback
 * would show capabilities nobody verified.
 */
export async function loadPublicCapabilities(): Promise<{
  items: PublicCapability[];
  summary: { available: number; total: number; sentence: string };
  degraded: boolean;
}> {
  try {
    const rows = await db.gridCapability.findMany({
      where: { publiclyListed: true },
      orderBy: [{ category: "asc" }, { label: "asc" }],
      select: { key: true, label: true, category: true, description: true, status: true },
    });

    const items = rows.map((row) => ({
      key: row.key,
      label: row.label,
      category: row.category,
      description: row.description,
      status: row.status,
      available: row.status === "AVAILABLE",
      publiclyListed: true,
    }));

    return { items, summary: publicSummary(items), degraded: false };
  } catch {
    return {
      items: [],
      summary: {
        available: 0,
        total: 0,
        sentence: "The capability register could not be read. No capability status is shown rather than a guessed one.",
      },
      degraded: true,
    };
  }
}

/**
 * Human wording for a status on a *public* page.
 *
 * Deliberately different from the admin wording: an operator needs the precise
 * state, a visitor needs to know whether it works today. Neither version softens
 * the answer into "coming soon" — that phrase invites a pre-order.
 */
export const PUBLIC_STATUS_LABEL: Record<string, string> = {
  AVAILABLE: "Available",
  NOT_CONFIGURED: "In development",
  NOT_TESTED: "In development",
  BLOCKED: "Not available",
  FAILED: "Under repair",
};

export const PUBLIC_STATUS_TONE: Record<string, string> = {
  AVAILABLE: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200",
  NOT_CONFIGURED: "border-ink-300 bg-ink-50 text-ink-600 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200/70",
  NOT_TESTED: "border-ink-300 bg-ink-50 text-ink-600 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200/70",
  BLOCKED: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200",
  FAILED: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
};

/** The services the platform intends to offer, filterable by what is live. */
export const SERVICE_OFFERS = [
  {
    slug: "research-briefs",
    title: "Research briefs",
    summary: "A structured brief on a defined question, with sources cited and inferences marked.",
    requiresCapability: "text-generation",
    audience: "Analysts, founders and teams who need a defensible starting point.",
  },
  {
    slug: "document-extraction",
    title: "Document extraction",
    summary: "Structured facts pulled from PDFs and office documents, each tied to its page.",
    requiresCapability: "document-understanding",
    audience: "Operations teams with document-heavy processes.",
  },
  {
    slug: "support-drafting",
    title: "Support reply drafting",
    summary: "A draft reply grounded in the customer's own record and published material.",
    requiresCapability: "text-generation",
    audience: "Support teams who want a first draft that is checked, not sent.",
  },
  {
    slug: "workflow-design",
    title: "Workflow design",
    summary: "A proposed automation with triggers, approval gates and irreversible steps marked.",
    requiresCapability: "text-generation",
    audience: "Teams who suspect a process could be automated but have not scoped it.",
  },
  {
    slug: "web-monitoring",
    title: "Web monitoring",
    summary: "Scheduled reads of allowlisted sources, reported with fetch status rather than a summary alone.",
    requiresCapability: "browser-research",
    audience: "Anyone tracking a set of public pages over time.",
  },
  {
    slug: "multimodal-review",
    title: "Multimodal review",
    summary: "Description and structure extraction from images, audio and short video.",
    requiresCapability: "image-understanding",
    audience: "Teams with media archives that need indexing.",
  },
] as const;
