"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/admin/page-primitives";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Bot, Sparkles, Play, Loader2, Settings2 } from "lucide-react";

type AiTask = {
  id: string;
  workflow: string;
  objective: string;
  prompt: string;
  status: string;
  result: string | null;
  sensitivity: string;
  approvalRequired: boolean;
  createdAt: string;
};

type WorkforceTask = { taskId: string; agentId: string; specialist: string; title: string; brief: string; dependsOn: string[]; status: string; approvalRequired: boolean; result: string | null; createdAt: string; completedAt: string | null };
type WorkforcePlanSummary = { id: string; goal: string; summary: string; status: string; createdAt: string };
type WorkforcePlan = WorkforcePlanSummary & { tasks: WorkforceTask[] };
type WorkforceAgentMetric = { id: string; name: string; domain: string; workflow: string; tasks: number; active: number; awaitingApproval: number; approved: number; delivered: number; failed: number; cancelled: number; avgDurationSeconds: number | null; lastRunAt: string | null; successRate: number | null };

const WORKFLOWS = [
  { value: "article-draft", label: "Article Draft" },
  { value: "case-study-draft", label: "Case Study Draft" },
  { value: "executive-summary", label: "Executive Summary" },
  { value: "proposal-draft", label: "Client Proposal Draft" },
  { value: "seo-brief", label: "SEO Brief" },
  { value: "social-post", label: "Social Post (LinkedIn)" },
  { value: "operations-audit", label: "Operations Audit" },
  { value: "university-research", label: "Higher Study: University Research" },
  { value: "scholarship-guide", label: "Higher Study: Scholarship Guide" },
  { value: "sop-draft", label: "Higher Study: Statement of Purpose" },
  { value: "supervisor-outreach", label: "Higher Study: Supervisor Cold Email" },
  { value: "visa-checklist", label: "Higher Study: Visa Checklist" },
  { value: "ielts-lesson", label: "English Learning: IELTS Lesson Plan" },
  { value: "practice-questions", label: "English Learning: Practice Questions" },
  { value: "speaking-cue-card", label: "English Learning: Speaking Cue Card" },
  { value: "writing-feedback", label: "English Learning: Writing Band Rubric" },
  { value: "vocabulary-pack", label: "English Learning: Academic Vocabulary Pack" },
];

const AI_PROVIDER_OPTIONS = [
  { value: "auto", label: "Automatic (configured fallback order)" },
  { value: "unorouter", label: "UnoRouter" },
  { value: "groq", label: "Groq" },
  { value: "gemini", label: "Google AI Studio" },
  { value: "cerebras", label: "Cerebras" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "github", label: "GitHub Models" },
  { value: "cloudflare", label: "Cloudflare Workers AI" },
  { value: "sambanova", label: "SambaNova Cloud" },
  { value: "zhipu", label: "Zhipu AI" },
  { value: "pollinations", label: "Pollinations.ai" },
  { value: "ollama", label: "Ollama (local)" },
  { value: "local-grounded", label: "ALAMINN grounded local" },
];

export default function AiAssistantPage() {
  return (
      <AiAssistantInner />
  );
}

function AiAssistantInner() {
  const [tasks, setTasks] = useState<AiTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [workflow, setWorkflow] = useState("article-draft");
  const [preferredProvider, setPreferredProvider] = useState("auto");
  const [objective, setObjective] = useState("");
  const [prompt, setPrompt] = useState("");
  const [sensitivity, setSensitivity] = useState("internal");
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [workforcePlans, setWorkforcePlans] = useState<WorkforcePlanSummary[]>([]);
  const [workforceCanCreate, setWorkforceCanCreate] = useState(false);
  const [workforceGoal, setWorkforceGoal] = useState("");
  const [workforceUsageConsent, setWorkforceUsageConsent] = useState(false);
  const [workforceBusy, setWorkforceBusy] = useState(false);
  const [workforceError, setWorkforceError] = useState("");
  const [workforcePlan, setWorkforcePlan] = useState<WorkforcePlan | null>(null);
  const [workforceMetrics, setWorkforceMetrics] = useState<WorkforceAgentMetric[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const env = await adminFetch<AiTask[]>("/api/v1/admin/ai-tasks?pageSize=50");
      setTasks(env.data);
      try {
        const plans = await adminFetch<{ plans: WorkforcePlanSummary[]; canCreate: boolean }>("/api/v1/admin/ai-workforce/plans");
        setWorkforcePlans(plans.data.plans);
        setWorkforceCanCreate(plans.data.canCreate);
      } catch { /* The governed task list remains usable if workforce access is not granted. */ }
      try {
        const metrics = await adminFetch<{ agents: WorkforceAgentMetric[] }>("/api/v1/admin/ai-workforce/metrics");
        setWorkforceMetrics(metrics.data.agents);
      } catch { setWorkforceMetrics(null); }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load AI tasks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!objective.trim() || !prompt.trim()) {
      toast.error("Objective and prompt are required");
      return;
    }
    setSubmitting(true);
    try {
      const env = await adminFetch<AiTask>("/api/v1/admin/ai-tasks", {
        method: "POST",
        body: JSON.stringify({
          workflow,
          objective,
          prompt,
          sensitivity,
          approvalRequired,
          preferredProvider,
          executeNow: true,
        }),
      });
      toast.success(env.message || "AI workflow draft completed.");
      setObjective("");
      setPrompt("");
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function rerunTask(id: string) {
    setRunningId(id);
    try {
      const env = await adminFetch<AiTask>(`/api/v1/admin/ai-tasks/${id}`, {
        method: "POST",
        body: JSON.stringify({ preferredProvider }),
      });
      toast.success(env.message || "Task executed.");
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Execution failed");
    } finally {
      setRunningId(null);
    }
  }

  async function openWorkforcePlan(id: string) {
    setWorkforceBusy(true);
    setWorkforceError("");
    try {
      const response = await adminFetch<WorkforcePlan>(`/api/v1/admin/ai-workforce/plans/${encodeURIComponent(id)}`);
      setWorkforcePlan(response.data);
    } catch (e) {
      setWorkforceError(e instanceof Error ? e.message : "Could not load this persisted plan.");
    } finally { setWorkforceBusy(false); }
  }

  async function createWorkforcePlan() {
    if (!workforceUsageConsent || workforceGoal.trim().length < 20 || workforceBusy) return;
    setWorkforceBusy(true);
    setWorkforceError("");
    try {
      const response = await adminFetch<WorkforcePlan>("/api/v1/admin/ai-workforce/plans", {
        method: "POST",
        body: JSON.stringify({ goal: workforceGoal.trim(), ownerConfirmed: true }),
      });
      setWorkforceGoal("");
      setWorkforceUsageConsent(false);
      setWorkforcePlan(response.data);
      toast.success("Growth plan saved as persistent specialist drafts. No task has run yet.");
      void load();
    } catch (e) {
      setWorkforceError(e instanceof Error ? e.message : "The AI Workforce could not create a plan.");
    } finally { setWorkforceBusy(false); }
  }

  async function queueWorkforceTask(taskId: string) {
    if (!workforcePlan || !workforceUsageConsent || workforceBusy) return;
    setWorkforceBusy(true);
    setWorkforceError("");
    try {
      await adminFetch(`/api/v1/admin/ai-workforce/plans/${encodeURIComponent(workforcePlan.id)}`, {
        method: "POST",
        body: JSON.stringify({ taskIds: [taskId], provider: preferredProvider, ownerConfirmed: true }),
      });
      setWorkforceUsageConsent(false);
      await openWorkforcePlan(workforcePlan.id);
      await load();
      toast.success("Selected draft-generation task queued. Its result will require human review.");
    } catch (e) {
      setWorkforceError(e instanceof Error ? e.message : "The specialist task could not be queued.");
    } finally { setWorkforceBusy(false); }
  }

  return (
    <div>
      <PageHeader
        title="AI Assistant & Governed Workflows"
        subtitle="Generate governed content, research, CRM, Higher Study and IELTS workflow drafts through configured providers. Provider availability, quotas and costs depend on each provider account and plan; outputs requiring review remain approval-gated."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/ai-agents">
              <Settings2 className="h-4 w-4 mr-1.5" />
              Configure Providers & Agents
            </Link>
          </Button>
        }
      />

      {workforceCanCreate && <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-orange-500" />AI Workforce Orchestrator</CardTitle>
          <CardDescription>Turn one goal into a sequenced, persistent plan across a fixed specialist roster. Plan creation only creates draft tasks. You must separately queue each task; results remain approval-gated and no external publication, messaging, CRM mutation or live action is performed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea value={workforceGoal} onChange={(event) => setWorkforceGoal(event.target.value)} rows={3} maxLength={3000} placeholder="Describe one growth goal, desired audience, timeline and constraints. Example: prepare a two-week launch plan for our new consulting service." aria-label="AI Workforce business goal" />
          <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={workforceUsageConsent} onChange={(event) => setWorkforceUsageConsent(event.target.checked)} className="mt-0.5" /><span>I authorize this AI request using the currently configured provider. Provider charges, quotas, privacy and availability depend on that provider’s plan; ALAMINN does not show aggregate AI billing here. I will review each result before any separate action.</span></label>
          <div className="flex flex-wrap gap-2 items-center">
            <Button onClick={() => void createWorkforcePlan()} disabled={workforceBusy || !workforceUsageConsent || workforceGoal.trim().length < 20}>{workforceBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{workforceBusy ? "Working…" : "Create draft plan"}</Button>
            {workforcePlans.length > 0 && <select aria-label="Load saved Workforce plan" value={workforcePlan?.id ?? ""} onChange={(event) => event.target.value && void openWorkforcePlan(event.target.value)} className="h-9 rounded-md border bg-background px-3 text-sm"><option value="">Open saved plan history…</option>{workforcePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.goal.slice(0, 90)} · {fmtDate(plan.createdAt)}</option>)}</select>}
            <Link href="/admin/approvals" className="text-sm underline underline-offset-4">Approval Center</Link>
          </div>
          {workforceError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{workforceError}</p>}
          {workforcePlan && <section className="space-y-3 rounded-lg border p-4" aria-label="Saved AI Workforce plan">
            <div><h3 className="font-semibold text-sm">{workforcePlan.goal}</h3><p className="text-xs text-muted-foreground mt-1">{workforcePlan.summary}</p><p className="text-[10px] text-muted-foreground mt-1">Saved {fmtDate(workforcePlan.createdAt)} · every specialist result is private and approval-required</p></div>
            {workforcePlan.tasks.map((task) => {
              const blockedBy = task.dependsOn.filter((agentId) => !workforcePlan.tasks.some((candidate) => candidate.agentId === agentId && ["approved", "delivered"].includes(candidate.status) && candidate.result));
              return <article key={task.taskId} className="rounded-md border bg-muted/20 p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{task.specialist}</Badge><Badge variant={task.status === "awaiting-approval" ? "secondary" : "outline"}>{task.status}</Badge><span className="font-medium text-sm">{task.title}</span></div>
                <p className="text-xs text-muted-foreground">{task.brief}</p>
                {task.dependsOn.length > 0 && <p className="text-[11px] text-muted-foreground">Depends on: {task.dependsOn.join(", ")}{blockedBy.length > 0 ? " · queue after prerequisites are approved" : " · prerequisites approved"}</p>}
                {task.status === "awaiting-approval" && <p className="text-xs">Review this saved result in <Link href="/admin/approvals" className="underline">Approval Center</Link> before using it downstream.</p>}
                {task.result && <details><summary className="cursor-pointer text-xs font-medium">View specialist result</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-background p-3 text-xs">{task.result}</pre></details>}
                <Button size="sm" variant="outline" disabled={workforceBusy || !workforceUsageConsent || task.status !== "draft" || blockedBy.length > 0} onClick={() => void queueWorkforceTask(task.taskId)}>{workforceBusy ? "Queueing…" : task.status !== "draft" ? "Already queued / reviewed" : blockedBy.length > 0 ? "Prerequisite approval required" : "Queue this specialist draft"}</Button>
              </article>;
            })}
          </section>}
        </CardContent>
      </Card>}

      {workforceMetrics !== null && (
      <Card className="mb-6" aria-label="AI Workforce performance">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base"><Bot className="h-4 w-4 text-orange-500" />AI Workforce performance</CardTitle>
            <CardDescription>Per-specialist counters read from persisted tasks. No agent is measured or declared as online, busy or healthy here — these are draft/execution counters only.</CardDescription>
          </div>
          <Link href="/admin/ai-agents" className="text-xs underline underline-offset-4 whitespace-nowrap">Agent directory</Link>
        </CardHeader>
        <CardContent>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-background">
                  <tr className="border-b text-left text-muted-foreground"><th className="py-1 pr-2 font-medium">Specialist</th><th className="py-1 pr-2 font-medium">Domain</th><th className="py-1 pr-2 font-medium text-right">Tasks</th><th className="py-1 pr-2 font-medium text-right">Active</th><th className="py-1 pr-2 font-medium text-right">Awaiting approval</th><th className="py-1 pr-2 font-medium text-right">Delivered</th><th className="py-1 pr-2 font-medium text-right">Failed</th><th className="py-1 font-medium text-right">Success rate</th></tr>
                </thead>
                <tbody>
                  {workforceMetrics.map((agent) => (
                    <tr key={agent.id} className="border-b border-muted/40 last:border-0">
                      <td className="py-1.5 pr-2 font-medium">{agent.name}</td>
                      <td className="py-1.5 pr-2 text-muted-foreground">{agent.domain}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{agent.tasks}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{agent.active}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{agent.awaitingApproval}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{agent.delivered}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{agent.failed}</td>
                      <td className="py-1.5 text-right tabular-nums">{agent.successRate === null ? "—" : `${Math.round(agent.successRate * 100)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
        </CardContent>
      </Card>)}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-orange-500" />
              Run AI Workflow
            </CardTitle>
            <CardDescription className="text-xs">
              Submits to the configured AI router. Cloud-provider usage may be subject to your account’s pricing, quotas and terms. This creates a draft result; it does not publish content or send messages.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Workflow</Label>
                  <select
                    aria-label="Workflow"
                    value={workflow}
                    onChange={(e) => setWorkflow(e.target.value)}
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  >
                    {WORKFLOWS.map((w) => (
                      <option key={w.value} value={w.value}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label>AI Provider</Label>
                  <select
                    aria-label="AI Provider"
                    value={preferredProvider}
                    onChange={(e) => setPreferredProvider(e.target.value)}
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  >
                    {AI_PROVIDER_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Objective *</Label>
                <Input
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder="One-line outcome expected"
                  maxLength={500}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Prompt / Brief *</Label>
                <Textarea
                  rows={5}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Context, audience, constraints, facts to include…"
                  maxLength={16000}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Sensitivity</Label>
                  <select
                    aria-label="Sensitivity"
                    value={sensitivity}
                    onChange={(e) => setSensitivity(e.target.value)}
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  >
                    <option value="public">Public</option>
                    <option value="internal">Internal</option>
                    <option value="confidential">Confidential</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approvalRequired}
                      onChange={(e) => setApprovalRequired(e.target.checked)}
                    />
                    Require human approval
                  </label>
                </div>
              </div>

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Generating draft…
                  </>
                ) : (
                  <>
                    <Bot className="h-4 w-4 mr-2" />
                    Generate workflow draft
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Tasks & Deliverables</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : tasks.length === 0 ? (
              <EmptyState message="No AI tasks yet — generate a workflow draft to start." />
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {tasks.map((t) => (
                  <div key={t.id} className="border rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-xs">
                          {t.workflow}
                        </Badge>
                        <Badge variant="secondary" className="text-xs">
                          {t.status}
                        </Badge>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        disabled={runningId === t.id}
                        onClick={() => void rerunTask(t.id)}
                      >
                        {runningId === t.id ? (
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3 mr-1" />
                        )}
                        {t.result ? "Re-run" : "Run"}
                      </Button>
                    </div>
                    <p className="text-sm font-medium line-clamp-1">{t.objective}</p>
                    {t.result && (
                      <pre className="text-xs text-muted-foreground bg-muted/30 p-2.5 rounded max-h-44 overflow-y-auto whitespace-pre-wrap">
                        {t.result}
                      </pre>
                    )}
                    <p className="text-xs text-muted-foreground">{fmtDate(t.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
