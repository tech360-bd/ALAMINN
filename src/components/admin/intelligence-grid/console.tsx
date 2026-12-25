"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BookKey,
  Boxes,
  Braces,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  GitBranch,
  Globe,
  HeartPulse,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  Network,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
  Workflow,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CAPABILITY_STATUS_MEANING,
  CAPABILITY_STATUS_TONE,
  type CapabilityStatus,
} from "@/lib/grid/capability-status";

/**
 * The Intelligence Grid command centre.
 *
 * Twenty-two panels over four endpoints. Two rules shape everything here:
 *
 *   1. **Nothing is computed for display that the server did not send.** No
 *      invented latency, no estimated cost, no guessed queue depth. If a number
 *      is absent the panel says "not measured".
 *
 *   2. **A refusal is rendered as a refusal, not as an empty state.** "No
 *      provider is configured" and "no failures" look identical in a naive
 *      dashboard and mean opposite things, so they are never both grey.
 *
 * The one piece of client logic is the run button, which posts and then renders
 * whatever came back — including a 409 with the reason the run did not happen.
 */

type Overview = {
  providers: {
    total: number;
    configured: number;
    withCredentials: number;
    items: {
      id: string;
      name: string;
      configured: boolean;
      keySource: string;
      keyHint: string | null;
      health: string;
      lastCheck: { status: string; checkedAt: string; latencyMs: number | null } | null;
      rateLimitNote: string;
    }[];
  };
  capabilities: {
    total: number;
    available: number;
    notConfigured: number;
    notTested: number;
    blocked: number;
    failed: number;
    publiclyAdvertisable: number;
    publicSentence: string;
    drifted: { key: string; stored: string }[];
  };
  tasks: {
    total: number;
    byStatus: Record<string, number>;
    recent: {
      id: string;
      reference: string;
      title: string;
      status: string;
      createdAt: string;
      finishedAt: string | null;
    }[];
  };
  workforce: { total: number; runnable: number; slugs: string[] };
  sandbox: {
    kind: string;
    available: boolean;
    evidence: string;
    missing: string[];
    limits: {
      kind: string;
      timeoutSec: number;
      memoryLimitMb: number | null;
      cpuShares: number | null;
      egress: string;
      secretsInherited: boolean;
      mounts: string[];
    };
    policies: { name: string; kind: string; available: boolean; note: string | null }[];
  };
  skills: { total: number; byStatus: Record<string, number> };
  integrations: {
    slug: string;
    name: string;
    kind: string;
    enabled: boolean;
    connected: boolean;
    lastTestedAt: string | null;
    lastTestError: string | null;
  }[];
  generatedAt: string;
};

type CapabilityRow = {
  key: string;
  label: string;
  category: string;
  description: string;
  storedStatus: string;
  derivedStatus: string;
  drifted: boolean;
  providerId: string | null;
  providerConfigured: boolean;
  statusNote: string | null;
  lastTestedAt: string | null;
  lastTestPassed: boolean | null;
  publiclyListed: boolean;
};

type TaskRow = {
  id: string;
  reference: string;
  title: string;
  status: string;
  leadAgentSlug: string | null;
  approvalRequired: boolean;
  stepCount: number;
  attempts: number;
  createdAt: string;
  finishedAt: string | null;
  failureReason: string | null;
};

type Envelope<T> = { success: boolean; message: string; data: T; errors: string[] };

const BASE = "/api/v1/admin/intelligence-grid";

function Panel({
  n,
  title,
  icon: Icon,
  children,
  tone = "default",
  aside,
}: {
  n: number;
  title: string;
  icon: typeof Activity;
  children: React.ReactNode;
  tone?: "default" | "warning" | "danger" | "ok";
  aside?: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border bg-white dark:bg-ink-900",
        tone === "default" && "border-ink-200 dark:border-blue-800/40",
        tone === "warning" && "border-amber-300/70 dark:border-amber-800/50",
        tone === "danger" && "border-rose-300/70 dark:border-rose-800/50",
        tone === "ok" && "border-emerald-300/70 dark:border-emerald-800/50",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200/70 px-4 py-3 dark:border-blue-800/30">
        <h2 className="flex items-center gap-2 font-display text-sm font-bold text-ink-950 dark:text-white">
          <span className="inline-flex size-6 items-center justify-center rounded-md bg-blue-50 text-[0.6875rem] font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
            {n}
          </span>
          <Icon className="size-4 text-ink-400" aria-hidden="true" />
          {title}
        </h2>
        {aside}
      </header>
      <div className="px-4 py-3.5">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 py-1 text-[0.8125rem]">
      <dt className="text-ink-500 dark:text-blue-300/70">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-ink-900 dark:text-blue-100">{children}</dd>
    </div>
  );
}

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide",
        className ??
          "border-ink-300 bg-ink-50 text-ink-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200",
      )}
    >
      {children}
    </span>
  );
}

const GREY = "border-ink-300 bg-ink-50 text-ink-600 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200/70";
const GREEN =
  "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200";
const AMBER =
  "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200";
const ROSE =
  "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200";

function fmt(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function healthTone(health: string): string {
  if (health === "reachable") return GREEN;
  if (health === "NOT_TESTED") return AMBER;
  if (health === "UNCONFIGURED") return GREY;
  return ROSE;
}

/** Map a health string to the six states the directive requires. */
function healthLabel(health: string): string {
  switch (health) {
    case "reachable":
      return "HEALTHY";
    case "rate_limited":
    case "timeout":
      return "DEGRADED";
    case "unauthenticated":
    case "error":
      return "UNAVAILABLE";
    case "UNCONFIGURED":
      return "NOT_CONFIGURED";
    case "NOT_TESTED":
      return "NOT_TESTED";
    default:
      return "BLOCKED";
  }
}

export function IntelligenceGridConsole({
  role,
  mayOperate,
  mayApprove,
  maySecurity,
}: {
  role: string;
  mayOperate: boolean;
  mayApprove: boolean;
  maySecurity: boolean;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newObjective, setNewObjective] = useState("");

  const load = useCallback(async () => {
    try {
      const [overviewRes, capRes, taskRes] = await Promise.all([
        fetch(BASE, { cache: "no-store" }),
        fetch(`${BASE}/capabilities`, { cache: "no-store" }),
        fetch(`${BASE}/tasks?limit=20`, { cache: "no-store" }),
      ]);

      if (!overviewRes.ok) {
        setLoadError(
          overviewRes.status === 403
            ? "Your role cannot read the Grid."
            : `The Grid could not be read (${overviewRes.status}).`,
        );
        setLoading(false);
        return;
      }

      const overview = (await overviewRes.json()) as Envelope<Overview>;
      setData(overview.data);

      if (capRes.ok) {
        const caps = (await capRes.json()) as Envelope<{ items: CapabilityRow[] }>;
        setCapabilities(caps.data.items);
      }
      if (taskRes.ok) {
        const t = (await taskRes.json()) as Envelope<{ items: TaskRow[] }>;
        setTasks(t.data.items);
      }
      setLoadError(null);
    } catch {
      setLoadError("The Grid could not be read.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const send = useCallback(
    async (url: string, method: "POST" | "PATCH", body: unknown, key: string) => {
      setBusy(key);
      setNotice(null);
      try {
        const res = await fetch(url, {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = (await res.json()) as Envelope<unknown> & { errors?: string[] };
        if (!res.ok || !json.success) {
          const detail = json.errors?.length ? ` (${json.errors.join(", ")})` : "";
          setNotice({ tone: "error", text: `${json.message || "Refused."}${detail}` });
          await load();
          return false;
        }
        setNotice({ tone: "ok", text: json.message || "Done." });
        await load();
        return true;
      } catch {
        setNotice({ tone: "error", text: "The request could not be completed." });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const taskCounts = data?.tasks.byStatus ?? {};
  const activeTasks = useMemo(
    () =>
      ["QUEUED", "RUNNING", "VALIDATING", "APPROVAL_REQUIRED", "NEEDS_HUMAN_REVIEW"].reduce(
        (sum, status) => sum + (taskCounts[status] ?? 0),
        0,
      ),
    [taskCounts],
  );

  if (loading && !data) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-ink-200 bg-white px-4 py-8 text-sm text-ink-600 dark:border-blue-800/40 dark:bg-ink-900 dark:text-blue-200/80">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Reading the Grid…
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-6 dark:border-rose-800 dark:bg-rose-950/40">
        <p className="flex items-center gap-2 text-sm font-semibold text-rose-900 dark:text-rose-200">
          <XCircle className="size-4" aria-hidden="true" />
          {loadError ?? "The Grid could not be read."}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3 text-sm font-semibold text-white hover:bg-rose-800"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }

  const configuredProviders = data.providers.withCredentials;
  const noProvider = configuredProviders === 0;

  return (
    <div className="space-y-4">
      {/* The one banner that matters. If no provider is configured, everything
          downstream is decorative, and saying so once at the top is more honest
          than repeating it in twenty panels. */}
      {noProvider && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[0.8125rem] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">No AI provider holds credentials in this environment.</p>
            <p className="mt-0.5 text-[0.75rem] leading-relaxed">
              {data.providers.total} adapters are registered and {data.providers.configured} are enabled, but none
              can authenticate. Agents cannot run, tasks will be blocked when executed, and no capability can
              reach AVAILABLE. This is a configuration fact, not a defect in the Grid.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-4 py-2.5 text-[0.8125rem]",
            notice.tone === "ok"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
          )}
        >
          {notice.tone === "ok" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Providers ready",
            value: `${configuredProviders} / ${data.providers.total}`,
            note: noProvider ? "None can authenticate" : `${data.providers.configured} enabled`,
            icon: KeyRound,
            tone: configuredProviders > 0 ? "ok" : "warn",
          },
          {
            label: "Capabilities available",
            value: `${data.capabilities.available} / ${data.capabilities.total}`,
            note: `${data.capabilities.notConfigured} not configured`,
            icon: Sparkles,
            tone: data.capabilities.available > 0 ? "ok" : "warn",
          },
          {
            label: "Active tasks",
            value: String(activeTasks),
            note: `${data.tasks.total} total`,
            icon: Workflow,
            tone: activeTasks > 0 ? "ok" : "muted",
          },
          {
            label: "Execution sandbox",
            value: data.sandbox.available ? "Available" : "Unavailable",
            note: data.sandbox.kind,
            icon: Terminal,
            tone: data.sandbox.available ? "ok" : "warn",
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-ink-200 bg-white px-4 py-3.5 dark:border-blue-800/40 dark:bg-ink-900"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/70">
                {card.label}
              </span>
              <card.icon
                className={cn(
                  "size-4",
                  card.tone === "ok" && "text-emerald-600 dark:text-emerald-400",
                  card.tone === "warn" && "text-amber-600 dark:text-amber-400",
                  card.tone === "muted" && "text-ink-400",
                )}
                aria-hidden="true"
              />
            </div>
            <p className="mt-1 font-display text-lg font-bold text-ink-950 dark:text-white">{card.value}</p>
            <p className="text-[0.6875rem] text-ink-500 dark:text-blue-300/60">{card.note}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* 1 ─ Executive overview */}
        <Panel n={1} title="Executive overview" icon={Gauge}>
          <dl>
            <Row label="Role">{role}</Row>
            <Row label="Agents defined">{data.workforce.total}</Row>
            <Row label="Agents able to run">
              <span className={data.workforce.runnable > 0 ? "" : "text-amber-700 dark:text-amber-300"}>
                {data.workforce.runnable} of {data.workforce.total}
              </span>
            </Row>
            <Row label="Public sentence">
              <span className="text-[0.75rem] leading-relaxed">{data.capabilities.publicSentence}</span>
            </Row>
            <Row label="Read at">{fmt(data.generatedAt)}</Row>
          </dl>
          <p className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-[0.6875rem] leading-relaxed text-ink-600 dark:bg-blue-950/30 dark:text-blue-200/70">
            An agent is only able to run when its required capability is AVAILABLE. Fifteen agents
            exist; the number above is how many could actually do their job right now.
          </p>
        </Panel>

        {/* 2 ─ Live system health */}
        <Panel
          n={2}
          title="Live system health"
          icon={HeartPulse}
          tone={data.providers.withCredentials === 0 ? "warning" : "default"}
        >
          <p className="mb-2 text-[0.75rem] text-ink-600 dark:text-blue-200/80">
            Model provider health, derived from the most recent real check. A provider with no check
            reads NOT_TESTED, not HEALTHY.
          </p>
          <ul className="space-y-1">
            {data.providers.items.slice(0, 10).map((provider) => (
              <li key={provider.id} className="flex flex-wrap items-center gap-2 py-0.5">
                <Pill className={healthTone(provider.health)}>{healthLabel(provider.health)}</Pill>
                <span className="text-[0.75rem] font-medium text-ink-800 dark:text-blue-100">{provider.name}</span>
                <span className="ml-auto text-[0.625rem] text-ink-400 dark:text-blue-400/60">
                  {provider.lastCheck ? fmt(provider.lastCheck.checkedAt) : "never checked"}
                </span>
              </li>
            ))}
          </ul>
          {mayOperate && (
            <div className="mt-3 border-t border-ink-200/70 pt-3 dark:border-blue-800/30">
              <button
                type="button"
                disabled={busy === "provider-check"}
                onClick={() =>
                  void send(`${BASE}/providers`, "POST", { providerId: "groq" }, "provider-check")
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-ink-300 bg-white px-2.5 text-[0.75rem] font-semibold text-ink-800 hover:bg-ink-50 disabled:opacity-50 dark:border-blue-800 dark:bg-ink-950 dark:text-blue-100"
              >
                {busy === "provider-check" ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Plug className="size-3" />
                )}
                Test Groq connection
              </button>
              <p className="mt-1 text-[0.625rem] text-ink-500 dark:text-blue-300/60">
                A test makes a real request. With no credential it records &ldquo;unconfigured&rdquo; and calls nothing.
              </p>
            </div>
          )}
        </Panel>

        {/* 3 ─ AI agent workforce */}
        <Panel n={3} title="AI agent workforce" icon={Users}>
          <dl>
            <Row label="Specialists">{data.workforce.total}</Row>
            <Row label="Runnable now">
              <span className={data.workforce.runnable > 0 ? "" : "text-amber-700 dark:text-amber-300"}>
                {data.workforce.runnable}
              </span>
            </Row>
          </dl>
          <div className="mt-2 flex flex-wrap gap-1">
            {data.workforce.slugs.map((slug) => (
              <span
                key={slug}
                className="rounded border border-ink-200 px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-600 dark:border-blue-800/40 dark:text-blue-300/70"
              >
                {slug}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-400 dark:text-blue-400/60">
            These are capabilities of one platform, not fifteen independent assistants. Delegation is
            only permitted from the orchestrator, and only to agents on its declared list.
          </p>
        </Panel>

        {/* 4 ─ Agent builder */}
        <Panel n={4} title="Agent builder" icon={Boxes} tone="warning">
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            The workforce is defined in code and seeded idempotently, not edited at runtime. That is a
            deliberate constraint: an agent is a permission set, and permission sets should change
            through review rather than through a form.
          </p>
          <p className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-[0.6875rem] leading-relaxed text-ink-600 dark:bg-blue-950/30 dark:text-blue-200/70">
            Adding an agent means adding a definition to <code>workforce.ts</code>, where a test
            enforces that it has a falsifiable purpose, a capability, finite limits and at least one
            escalation rule. There is no form here because there is no safe form here.
          </p>
        </Panel>

        {/* 5 ─ Multi-agent orchestration */}
        <Panel n={5} title="Multi-agent orchestration" icon={GitBranch}>
          <div className="mb-2 grid grid-cols-2 gap-2 text-[0.75rem]">
            {[
              ["Queued", taskCounts.QUEUED ?? 0],
              ["Running", taskCounts.RUNNING ?? 0],
              ["Awaiting approval", taskCounts.APPROVAL_REQUIRED ?? 0],
              ["Needs review", taskCounts.NEEDS_HUMAN_REVIEW ?? 0],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-ink-200/70 px-2.5 py-1.5 dark:border-blue-800/30">
                <p className="text-[0.625rem] uppercase tracking-wide text-ink-500 dark:text-blue-300/60">{label}</p>
                <p className="font-display text-base font-bold text-ink-950 dark:text-white">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-[0.6875rem] leading-relaxed text-ink-500 dark:text-blue-300/70">
            Lifecycle: CREATED → PLANNED → APPROVAL_REQUIRED → QUEUED → RUNNING → VALIDATING →
            COMPLETED. A task cannot reach COMPLETED except from VALIDATING, so a model response alone
            never completes it.
          </p>
        </Panel>

        {/* 6 ─ Model intelligence hub */}
        <Panel n={6} title="Model intelligence hub" icon={Cpu}>
          <dl>
            <Row label="Adapters">{data.providers.total}</Row>
            <Row label="Enabled">{data.providers.configured}</Row>
            <Row label="With credentials">
              <span className={configuredProviders > 0 ? "" : "text-amber-700 dark:text-amber-300"}>
                {configuredProviders}
              </span>
            </Row>
          </dl>
          <ul className="mt-2 space-y-0.5">
            {data.providers.items.slice(0, 8).map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-[0.6875rem]">
                <span
                  className={cn(
                    "inline-block size-1.5 rounded-full",
                    p.configured ? "bg-emerald-500" : "bg-ink-300 dark:bg-blue-800",
                  )}
                  aria-hidden="true"
                />
                <span className="text-ink-700 dark:text-blue-200/80">{p.name}</span>
                <span className="ml-auto font-mono text-[0.5625rem] text-ink-400 dark:text-blue-400/50">
                  {p.configured ? p.keyHint : "no key"}
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        {/* 7 ─ Model routing and cost control */}
        <Panel n={7} title="Model routing and cost control" icon={Network} tone="warning">
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Routing is handled by the existing free-first router: nineteen adapters with a fallback
            chain, per-provider circuit breakers and a shared prompt cache.
          </p>
          <dl className="mt-2">
            <Row label="Cost tracking">
              <span className="text-amber-700 dark:text-amber-300">Not implemented</span>
            </Row>
            <Row label="Reason">
              <span className="text-[0.75rem]">
                Token accounting requires provider-reported usage, which varies by adapter and is absent
                when no provider is configured. A cost figure here would be invented.
              </span>
            </Row>
          </dl>
        </Panel>

        {/* 8 ─ Knowledge and memory */}
        <Panel n={8} title="Knowledge and memory" icon={Database} tone="warning">
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Knowledge retrieval exists and is wired to embeddings, which are NOT_CONFIGURED here because
            no embedding provider holds a credential. Collections are access-controlled per agent.
          </p>
          <p className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-[0.6875rem] leading-relaxed text-ink-600 dark:bg-blue-950/30 dark:text-blue-200/70">
            Without a working embedding provider, semantic search degrades to the existing local
            hash-embedding fallback, which is lexical rather than semantic. That distinction is not
            hidden from an operator.
          </p>
        </Panel>

        {/* 9 ─ Skills and tool registry */}
        <Panel n={9} title="Skills and tool registry" icon={Braces}>
          <dl>
            <Row label="Skills">{data.skills.total}</Row>
            <Row label="By status">
              {Object.keys(data.skills.byStatus).length === 0
                ? "none recorded"
                : Object.entries(data.skills.byStatus)
                    .map(([status, count]) => `${status}: ${count}`)
                    .join(", ")}
            </Row>
          </dl>
          <p className="mt-2 text-[0.6875rem] leading-relaxed text-ink-500 dark:text-blue-300/70">
            The skills laboratory has no published skills. A skill reaches PUBLISHED only after static
            analysis, tests and a security check, each recorded as evidence, and an explicit human
            review. None of that has happened, so none is claimed.
          </p>
        </Panel>

        {/* 10 ─ Secure execution environments */}
        <Panel
          n={10}
          title="Secure execution environments"
          icon={Terminal}
          tone={data.sandbox.available ? "default" : "danger"}
        >
          <dl>
            <Row label="Kind">{data.sandbox.kind}</Row>
            <Row label="Available">
              <Pill className={data.sandbox.available ? GREEN : ROSE}>
                {data.sandbox.available ? "YES" : "NO"}
              </Pill>
            </Row>
            <Row label="Observed">{data.sandbox.evidence}</Row>
            <Row label="Timeout">{data.sandbox.limits.timeoutSec}s</Row>
            <Row label="Memory cap">
              {data.sandbox.limits.memoryLimitMb ? `${data.sandbox.limits.memoryLimitMb} MB` : "not enforceable"}
            </Row>
            <Row label="Egress">{data.sandbox.limits.egress}</Row>
            <Row label="Secrets inherited">
              <span className="text-rose-700 dark:text-rose-300">
                {data.sandbox.limits.secretsInherited ? "yes — child processes inherit env" : "no"}
              </span>
            </Row>
          </dl>
          {data.sandbox.missing.length > 0 && (
            <ul className="mt-2 space-y-1">
              {data.sandbox.missing.map((gap) => (
                <li key={gap} className="flex items-start gap-1.5 text-[0.6875rem] text-rose-800 dark:text-rose-200/80">
                  <XCircle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  {gap}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[0.6875rem] leading-relaxed text-rose-900 dark:bg-rose-950/30 dark:text-rose-200/80">
            Code execution is disabled. Running generated code here would mean running it with
            production credentials in reach and the host filesystem visible. The infrastructure
            requirement is a container runtime with a non-root user and an egress policy.
          </p>
        </Panel>

        {/* 11 ─ Workflow automation */}
        <Panel n={11} title="Workflow automation" icon={Workflow}>
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Workflows are tasks with a saved plan. Creating one writes the plan and its steps before
            execution, so a crash leaves a resumable record rather than a gap.
          </p>
          <dl className="mt-2">
            <Row label="Total tasks">{data.tasks.total}</Row>
            <Row label="Completed">{taskCounts.COMPLETED ?? 0}</Row>
            <Row label="Blocked">{taskCounts.BLOCKED ?? 0}</Row>
            <Row label="Failed">{taskCounts.FAILED ?? 0}</Row>
          </dl>
        </Panel>

        {/* 12 ─ Browser and web intelligence */}
        <Panel n={12} title="Browser and web intelligence" icon={Globe} tone="warning">
          <dl>
            <Row label="Capability">
              <Pill className={GREY}>NOT_CONFIGURED</Pill>
            </Row>
            <Row label="Reason">
              <span className="text-[0.75rem]">
                No browser automation adapter is wired. The web-fetch tool exists for allowlisted hosts
                but no provider serves the research capability, so the agent cannot run.
              </span>
            </Row>
          </dl>
        </Panel>

        {/* 13 ─ Multimodal intelligence */}
        <Panel n={13} title="Multimodal intelligence" icon={Layers}>
          <ul className="space-y-1">
            {capabilities.slice(0, 10).map((capability) => (
              <li key={capability.key} className="flex flex-wrap items-center gap-2">
                <Pill
                  className={
                    CAPABILITY_STATUS_TONE[capability.derivedStatus as CapabilityStatus] ?? GREY
                  }
                >
                  {capability.derivedStatus.replace(/_/g, " ")}
                </Pill>
                <span className="text-[0.75rem] font-medium text-ink-800 dark:text-blue-100">
                  {capability.label}
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        {/* 14 ─ API gateway */}
        <Panel n={14} title="API gateway" icon={Plug}>
          <dl>
            <Row label="Public enquiries">
              <Link href="/intelligence/contact" className="text-blue-700 hover:underline dark:text-blue-300">
                /intelligence/contact
              </Link>
            </Row>
            <Row label="Admin APIs">
              <span className="font-mono text-[0.6875rem]">/api/v1/admin/intelligence-grid/*</span>
            </Row>
            <Row label="Authentication">JWT cookie + per-route permission + DB session</Row>
          </dl>
          <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-500 dark:text-blue-300/70">
            Every route re-checks the permission against the database on each request. The proxy gate
            is a second layer, not the only one.
          </p>
        </Panel>

        {/* 15 ─ MCP and external integrations */}
        <Panel n={15} title="MCP and external integrations" icon={Network}>
          {data.integrations.length === 0 ? (
            <p className="text-[0.75rem] text-ink-500 dark:text-blue-300/60">
              No integration is registered. A registered integration is not a connected one: connection
              requires a test that passed, and the test writes the timestamp that makes it true.
            </p>
          ) : (
            <ul className="space-y-1">
              {data.integrations.map((integration) => (
                <li key={integration.slug} className="flex flex-wrap items-center gap-2">
                  <Pill className={integration.connected ? GREEN : GREY}>
                    {integration.connected ? "CONNECTED" : "NOT_CONNECTED"}
                  </Pill>
                  <span className="text-[0.75rem]">{integration.name}</span>
                  <span className="ml-auto text-[0.625rem] text-ink-400">{integration.kind}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* 16 ─ Customer and service management */}
        <Panel n={16} title="Customer and service management" icon={Users}>
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Public visitors submit enquiries through <code>/intelligence/contact</code>. Customer
            accounts, tenants and entitlements are not activated: there is no working payment or
            entitlement system, and creating plans without one would be a billing claim we cannot honour.
          </p>
          <dl className="mt-2">
            <Row label="Tenant isolation">enforced at the model layer, not yet in use</Row>
            <Row label="Paid plans">not activated</Row>
          </dl>
        </Panel>

        {/* 17 ─ Usage and resource analytics */}
        <Panel n={17} title="Usage and resource analytics" icon={Activity} tone="warning">
          <dl>
            <Row label="Token usage">
              <span className="text-amber-700 dark:text-amber-300">Not measured</span>
            </Row>
            <Row label="Reason">
              <span className="text-[0.75rem]">
                No provider has been called, so there is no usage to record. A zero here would read as
                &ldquo;no spend&rdquo; when it means &ldquo;no traffic&rdquo;.
              </span>
            </Row>
          </dl>
        </Panel>

        {/* 18 ─ Security and permissions */}
        <Panel n={18} title="Security and permissions" icon={ShieldCheck}>
          <dl>
            <Row label="Your role">{role}</Row>
            <Row label="Operate">{mayOperate ? "yes" : "no"}</Row>
            <Row label="Approve">{mayApprove ? "yes" : "no"}</Row>
            <Row label="Security surface">{maySecurity ? "yes" : "no"}</Row>
            <Row label="Key exposure">masked hints only; values never leave the server</Row>
          </dl>
        </Panel>

        {/* 19 ─ Audit and evidence centre */}
        <Panel n={19} title="Audit and evidence centre" icon={BookKey}>
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Every Grid mutation writes an audit row with actor, action, resource, and the previous and
            new state. The audit trail below is the task ledger; the full log lives in the existing
            audit centre.
          </p>
          <Link
            href="/admin/audit-logs"
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-ink-300 bg-white px-2.5 text-[0.75rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-950 dark:text-blue-100"
          >
            Open the audit trail
          </Link>
        </Panel>

        {/* 20 ─ Evaluation and quality control */}
        <Panel n={20} title="Evaluation and quality control" icon={ListChecks} tone="warning">
          <p className="text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            Output validation is implemented: a task must satisfy every declared requirement before it
            can complete. Quality evaluation — model-graded scoring of output — is not implemented,
            because it would require a judge model that is not configured.
          </p>
        </Panel>

        {/* 21 ─ Failure recovery */}
        <Panel n={21} title="Failure recovery" icon={RefreshCw}>
          <dl>
            <Row label="Blocked tasks">{taskCounts.BLOCKED ?? 0}</Row>
            <Row label="Needs review">{taskCounts.NEEDS_HUMAN_REVIEW ?? 0}</Row>
            <Row label="Expired">{taskCounts.EXPIRED ?? 0}</Row>
          </dl>
          <p className="mt-2 text-[0.6875rem] leading-relaxed text-ink-500 dark:text-blue-300/70">
            Resumption is step-aware: a succeeded irreversible step is never re-run, and an interrupted
            irreversible step stops for review rather than guessing whether the external effect happened.
          </p>
        </Panel>

        {/* 22 ─ System configuration */}
        <Panel n={22} title="System configuration" icon={Server}>
          <dl>
            <Row label="Sandbox policy">{data.sandbox.policies[0]?.kind ?? "not recorded"}</Row>
            <Row label="Policy available">
              <Pill className={data.sandbox.policies[0]?.available ? GREEN : ROSE}>
                {data.sandbox.policies[0]?.available ? "YES" : "NO"}
              </Pill>
            </Row>
            <Row label="Fallback routing">free-first, nineteen adapters</Row>
          </dl>
          <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-500 dark:text-blue-300/70">
            Configuration that would weaken a gate is not exposed here. The sandbox policy is read from
            the host on each read, so a policy row cannot claim an isolation the host does not provide.
          </p>
        </Panel>
      </div>

      {/* ── Task operations ───────────────────────────────────────────────── */}
      <Panel
        n={23}
        title="Task operations"
        icon={Workflow}
        tone={noProvider ? "warning" : "default"}
        aside={<Pill>{tasks.length} recent</Pill>}
      >
        {mayOperate ? (
          <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end">
            <label className="text-[0.6875rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/70">
              Title
              <input
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                placeholder="Weekly research note"
                className="mt-1 h-9 w-full rounded-lg border border-ink-300 bg-white px-2.5 text-[0.8125rem] font-medium normal-case tracking-normal text-ink-900 dark:border-blue-800 dark:bg-ink-950 dark:text-white"
              />
            </label>
            <label className="text-[0.6875rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/70">
              Objective
              <input
                value={newObjective}
                onChange={(event) => setNewObjective(event.target.value)}
                placeholder="What should the workforce produce?"
                className="mt-1 h-9 w-full rounded-lg border border-ink-300 bg-white px-2.5 text-[0.8125rem] font-medium normal-case tracking-normal text-ink-900 dark:border-blue-800 dark:bg-ink-950 dark:text-white"
              />
            </label>
            <button
              type="button"
              disabled={busy === "create-task" || newTitle.trim().length < 3 || newObjective.trim().length < 10}
              onClick={async () => {
                const ok = await send(
                  `${BASE}/tasks`,
                  "POST",
                  { title: newTitle, objective: newObjective, approvalRequired: true },
                  "create-task",
                );
                if (ok) {
                  setNewTitle("");
                  setNewObjective("");
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink-900 px-3 text-sm font-semibold text-white hover:bg-ink-800 disabled:opacity-40 dark:bg-blue-700 dark:hover:bg-blue-600"
            >
              {busy === "create-task" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              Create task
            </button>
          </div>
        ) : (
          <p className="mb-3 text-[0.75rem] text-ink-500 dark:text-blue-300/60">
            Your role can read tasks but not create them.
          </p>
        )}

        {tasks.length === 0 ? (
          <p className="text-[0.75rem] text-ink-500 dark:text-blue-300/60">
            No task has been created. Nothing is running, and nothing is claiming to.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {tasks.map((task) => (
              <li
                key={task.id}
                className="rounded-lg border border-ink-200/70 px-2.5 py-2 dark:border-blue-800/30"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Pill
                    className={
                      task.status === "COMPLETED"
                        ? GREEN
                        : task.status === "FAILED" || task.status === "BLOCKED"
                          ? ROSE
                          : task.status === "APPROVAL_REQUIRED" || task.status === "NEEDS_HUMAN_REVIEW"
                            ? AMBER
                            : GREY
                    }
                  >
                    {task.status.replace(/_/g, " ")}
                  </Pill>
                  <span className="font-mono text-[0.625rem] text-ink-500 dark:text-blue-300/60">{task.reference}</span>
                  <span className="text-[0.75rem] font-medium text-ink-900 dark:text-blue-100">{task.title}</span>
                  <span className="ml-auto text-[0.625rem] text-ink-400 dark:text-blue-400/60">
                    {fmt(task.createdAt)}
                  </span>
                </div>
                {task.failureReason && (
                  <p className="mt-1 text-[0.6875rem] text-rose-700 dark:text-rose-300/80">{task.failureReason}</p>
                )}
                {mayOperate && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {task.status === "PLANNED" && (
                      <button
                        type="button"
                        disabled={busy === `run-${task.id}`}
                        onClick={() => void send(`${BASE}/tasks/${task.id}/run`, "POST", {}, `run-${task.id}`)}
                        className="inline-flex h-7 items-center gap-1 rounded border border-ink-300 px-2 text-[0.6875rem] font-semibold hover:bg-ink-50 disabled:opacity-50 dark:border-blue-800 dark:hover:bg-blue-950/40"
                      >
                        {busy === `run-${task.id}` ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Activity className="size-3" />
                        )}
                        Run
                      </button>
                    )}
                    {task.status === "APPROVAL_REQUIRED" && mayApprove && (
                      <button
                        type="button"
                        disabled={busy === `approve-${task.id}`}
                        onClick={() =>
                          void send(
                            `${BASE}/tasks/${task.id}`,
                            "PATCH",
                            { action: "approve", approvalRef: `console-${Date.now()}` },
                            `approve-${task.id}`,
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 text-[0.6875rem] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                      >
                        {busy === `approve-${task.id}` ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="size-3" />
                        )}
                        Approve
                      </button>
                    )}
                    {["PLANNED", "QUEUED", "APPROVAL_REQUIRED", "NEEDS_HUMAN_REVIEW"].includes(task.status) && (
                      <button
                        type="button"
                        disabled={busy === `cancel-${task.id}`}
                        onClick={() =>
                          void send(
                            `${BASE}/tasks/${task.id}`,
                            "PATCH",
                            { status: "CANCELLED", reason: "Cancelled from the command centre." },
                            `cancel-${task.id}`,
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded border border-ink-300 px-2 text-[0.6875rem] font-semibold hover:bg-ink-50 disabled:opacity-50 dark:border-blue-800 dark:hover:bg-blue-950/40"
                      >
                        <XCircle className="size-3" />
                        Cancel
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ── Capability matrix ─────────────────────────────────────────────── */}
      <Panel n={24} title="Capability matrix" icon={Layers} aside={<Pill>{capabilities.length} capabilities</Pill>}>
        <p className="mb-2 text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
          Status is derived, not stored by hand. A capability is AVAILABLE only when a provider is
          configured <em>and</em> a test passed within the last {30} days.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.75rem]">
            <thead>
              <tr className="border-b border-ink-200 text-[0.625rem] uppercase tracking-wide text-ink-500 dark:border-blue-800/30 dark:text-blue-300/60">
                <th className="py-1.5 pr-2 font-bold">Capability</th>
                <th className="py-1.5 pr-2 font-bold">Status</th>
                <th className="py-1.5 pr-2 font-bold">Provider</th>
                <th className="py-1.5 pr-2 font-bold">Last test</th>
                <th className="py-1.5 font-bold">Public</th>
              </tr>
            </thead>
            <tbody>
              {capabilities.map((capability) => (
                <tr key={capability.key} className="border-b border-ink-100 dark:border-blue-900/20">
                  <td className="py-1.5 pr-2">
                    <p className="font-medium text-ink-900 dark:text-blue-100">{capability.label}</p>
                    <p className="font-mono text-[0.5625rem] text-ink-400 dark:text-blue-400/50">{capability.key}</p>
                  </td>
                  <td className="py-1.5 pr-2">
                    <Pill className={CAPABILITY_STATUS_TONE[capability.derivedStatus as CapabilityStatus] ?? GREY}>
                      {capability.derivedStatus.replace(/_/g, " ")}
                    </Pill>
                    {capability.drifted && (
                      <p className="mt-0.5 text-[0.5625rem] text-amber-700 dark:text-amber-300">
                        stored: {capability.storedStatus}
                      </p>
                    )}
                  </td>
                  <td className="py-1.5 pr-2">
                    <span className="font-mono text-[0.625rem] text-ink-600 dark:text-blue-300/70">
                      {capability.providerId ?? "none"}
                    </span>
                    {!capability.providerConfigured && capability.providerId && (
                      <p className="text-[0.5625rem] text-ink-400">no credential</p>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-[0.6875rem] text-ink-600 dark:text-blue-300/70">
                    {capability.lastTestedAt ? (
                      <>
                        {fmt(capability.lastTestedAt)}
                        <span className={capability.lastTestPassed ? " text-emerald-600" : " text-rose-600"}>
                          {capability.lastTestPassed ? " pass" : " fail"}
                        </span>
                      </>
                    ) : (
                      "never"
                    )}
                  </td>
                  <td className="py-1.5 text-[0.6875rem] text-ink-600 dark:text-blue-300/70">
                    {capability.publiclyListed ? "listed" : "hidden"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-400 dark:text-blue-400/60">
          {CAPABILITY_STATUS_MEANING.NOT_CONFIGURED} A capability that has never been tested is not
          reported as working.
        </p>
      </Panel>

      <p className="pb-2 text-center text-[0.625rem] text-ink-400 dark:text-blue-400/50">
        Read at {fmt(data.generatedAt)} · {data.providers.total} adapters · {data.workforce.total} agents ·{" "}
        {data.capabilities.total} capabilities
      </p>
    </div>
  );
}
