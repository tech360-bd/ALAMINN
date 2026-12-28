"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch, type ApiEnvelope } from "@/components/admin/lib";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  BookOpen,
  Code2,
  GitBranch,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";

type KnowledgeSourceItem = {
  id: string;
  title: string;
  collection: string;
  sourceType: string;
  sourceUri: string;
  version: number;
  hasRollback: boolean;
  trustLevel: string;
  pipelineStage: string;
  quarantineReason: string | null;
  ageDays: number;
  freshnessDays: number;
  isStale: boolean;
};

type KnowledgeIngestResult = {
  quarantined: boolean;
  deduplicated: boolean;
};

async function postKnowledgeDocument(
  form: FormData
): Promise<ApiEnvelope<KnowledgeIngestResult>> {
  // Do not set content-type manually: the browser must generate the multipart
  // boundary. This is the same pattern used by the existing upload widget.
  const response = await fetch("/api/v1/admin/alamin-ai/knowledge-library", {
    method: "POST",
    credentials: "include",
    body: form,
  });
  let envelope: ApiEnvelope<KnowledgeIngestResult> | null = null;
  try {
    envelope = (await response.json()) as ApiEnvelope<KnowledgeIngestResult>;
  } catch {
    throw new Error(`HTTP ${response.status}: invalid JSON response`);
  }
  if (!envelope || !response.ok || !envelope.success) {
    throw new Error(envelope?.message || `HTTP ${response.status}`);
  }
  return envelope;
}

type SkillItem = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  version: string;
  checksum: string;
  visibility: string;
  requiredScopes: string[];
  securityReviewStatus: string;
  securityNotes: string;
  approvalStatus: string;
  hasRollback: boolean;
};

type WorkflowTemplateItem = {
  id: string;
  name: string;
  description: string;
  trustBoundary: string;
  specialists: string[];
  requiresApprovalBeforeFinalize: boolean;
  steps: string[];
};

type SpecialistItem = {
  id: string;
  name: string;
  responsibility: string;
  allowedInPublic: boolean;
  allowedTools: string[];
  requiresApprovalTools: string[];
  maxSteps: number;
};

type ProviderIntelItem = {
  id: string;
  name: string;
  category: string;
  modelIdentifier: string;
  costTier: string;
  credentialConfigured: boolean;
  availabilityStatus: string;
  notes: string;
};

type OrchestrationRunItem = {
  id: string;
  workflowTemplate: string;
  goalSummary: string;
  selectedSpecialists: string[];
  status: string;
  stepsCompleted: number;
  maxSteps: number;
  tokensUsed: number;
  pendingApproval: Record<string, unknown> | null;
  outputSummary: string;
  errorDetails: string | null;
  startedAt: string;
};

export function KnowledgeRagConsolePanel() {
  const [sources, setSources] = useState<KnowledgeSourceItem[]>([]);
  const [collection, setCollection] = useState<"public" | "private_owner" | "operational">("private_owner");
  const [sourceType, setSourceType] = useState<"markdown" | "url" | "pdf" | "github_repo">("markdown");
  const [title, setTitle] = useState("");
  const [sourceUri, setSourceUri] = useState("");
  const [content, setContent] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [ragBoundary, setRagBoundary] = useState<"private_owner" | "public_visitor">("private_owner");
  const [citations, setCitations] = useState<
    Array<{ citationId: string; citationLabel: string; collection: string; excerpt: string }>
  >([]);
  const [busy, setBusy] = useState(false);

  const loadSources = useCallback(async () => {
    try {
      const env = await adminFetch<{ sources: KnowledgeSourceItem[] }>(
        "/api/v1/admin/alamin-ai/knowledge-library"
      );
      setSources(env.data.sources ?? []);
    } catch {
      /* ignore initial load errors */
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (active) await loadSources();
    })();
    return () => {
      active = false;
    };
  }, [loadSources]);

  const handleIngest = async () => {
    if (!title.trim() && !documentFile) {
      toast.error("Provide a source title or choose a document.");
      return;
    }
    setBusy(true);
    try {
      let env: ApiEnvelope<KnowledgeIngestResult>;
      if (documentFile) {
        const form = new FormData();
        form.append("file", documentFile);
        form.append("collection", collection);
        if (title.trim()) form.append("title", title.trim());
        if (sourceUri.trim()) form.append("sourceUri", sourceUri.trim());
        env = await postKnowledgeDocument(form);
      } else {
        env = await adminFetch<KnowledgeIngestResult>(
          "/api/v1/admin/alamin-ai/knowledge-library",
          {
            method: "POST",
            body: JSON.stringify({
              action: "ingest",
              collection,
              sourceType,
              title,
              sourceUri,
              content,
            }),
          }
        );
      }
      setTitle("");
      setContent("");
      setDocumentFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadSources();
      toast[env.data.quarantined ? "warning" : "success"](env.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ingestion failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSearchRag = async () => {
    if (!searchQuery.trim()) return;
    setBusy(true);
    try {
      const env = await adminFetch<{
        ragPreview: {
          citations: Array<{
            citationId: string;
            citationLabel: string;
            collection: string;
            excerpt: string;
          }>;
        } | null;
      }>(
        `/api/v1/admin/alamin-ai/knowledge-library?q=${encodeURIComponent(searchQuery)}&boundary=${ragBoundary}`
      );
      setCitations(env.data.ragPreview?.citations ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "RAG test failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (sourceId: string) => {
    try {
      await adminFetch("/api/v1/admin/alamin-ai/knowledge-library", {
        method: "POST",
        body: JSON.stringify({ action: "rollback", sourceId }),
      });
      await loadSources();
      toast.success("Rolled back Knowledge Source to previous snapshot.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rollback failed");
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-slate-100">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
          <BookOpen className="h-4 w-4" />
          Knowledge Ingestion &amp; Quarantine Pipeline
        </div>
        <p className="text-xs text-slate-400">
          `Discover → Quarantine → Scan → Chunk → Embed → Publish`. Private collections never enter public visitor RAG.
        </p>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Collection Boundary</label>
            <select
              value={collection}
              onChange={(e) =>
                setCollection(e.target.value as "public" | "private_owner" | "operational")
              }
              className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
            >
              <option value="private_owner">Private Owner Only</option>
              <option value="operational">Operational Runbooks</option>
              <option value="public">Approved Public Website</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Source Format</label>
            <select
              value={sourceType}
              onChange={(e) =>
                setSourceType(e.target.value as "markdown" | "url" | "pdf" | "github_repo")
              }
              className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5"
            >
              <option value="markdown">Markdown / Notes</option>
              <option value="url">HTTPS URL</option>
              <option value="pdf">PDF Extracted Text</option>
              <option value="github_repo">GitHub Repo Docs</option>
            </select>
          </div>
        </div>

        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Document / Source Title (optional with upload)..."
          className="bg-slate-900 border-slate-700 text-xs"
        />
        <Input
          value={sourceUri}
          onChange={(e) => setSourceUri(e.target.value)}
          placeholder="HTTPS Source URL (optional if content pasted)..."
          className="bg-slate-900 border-slate-700 text-xs"
        />
        <div className="space-y-1">
          <Input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.markdown,.html,.htm,.csv,.pdf,.docx,.xlsx"
            onChange={(e) => setDocumentFile(e.target.files?.[0] ?? null)}
            className="bg-slate-900 border-slate-700 text-xs file:mr-2 file:text-cyan-300"
            aria-label="Upload a knowledge document"
          />
          <p className="text-[11px] text-slate-500">
            Optional TXT, Markdown, HTML, CSV, PDF, DOCX or XLSX upload (10 MB max).
            Image/scanned OCR requires a separately approved service.
          </p>
          {documentFile ? (
            <p className="text-[11px] text-cyan-300">Selected: {documentFile.name}</p>
          ) : null}
        </div>
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          disabled={Boolean(documentFile)}
          rows={4}
          placeholder={
            documentFile
              ? "Document selected; pasted text is not used for this upload."
              : "Source body (scanned for prompt injection before indexing)..."
          }
          className="bg-slate-900 border-slate-700 text-xs"
        />
        <Button
          type="button"
          disabled={busy}
          onClick={() => void handleIngest()}
          className="w-full bg-cyan-600 hover:bg-cyan-500 text-white text-xs"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
          Scan, Chunk &amp; Index Source
        </Button>
      </div>

      <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4">
        {/* Trust-Boundary RAG Tester */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
          <div className="text-xs font-bold text-emerald-300">
            Verify Trust-Boundary Hybrid RAG Filtering (Before Model Context)
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={ragBoundary}
              onChange={(e) =>
                setRagBoundary(e.target.value as "private_owner" | "public_visitor")
              }
              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1 text-xs"
            >
              <option value="private_owner">Simulate Owner Private Boundary</option>
              <option value="public_visitor">Simulate Public Visitor Boundary (Public Only)</option>
            </select>
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Test Bangla or English RAG query..."
              className="flex-1 h-8 bg-slate-950 border-slate-700 text-xs"
            />
            <Button
              size="sm"
              onClick={() => void handleSearchRag()}
              className="h-8 bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
            >
              Test Retrieval
            </Button>
          </div>
          {citations.length > 0 && (
            <div className="space-y-1.5 pt-2">
              {citations.map((c) => (
                <div
                  key={c.citationId}
                  className="rounded bg-slate-950 border border-slate-800 p-2 text-xs"
                >
                  <div className="font-mono text-[10px] text-cyan-300">
                    [{c.collection.toUpperCase()}] {c.citationLabel}
                  </div>
                  <div className="text-slate-300 mt-0.5">{c.excerpt}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Indexed Sources List */}
        <div className="space-y-2 max-h-[340px] overflow-y-auto">
          <div className="text-xs font-mono uppercase text-slate-400">
            Versioned Knowledge Library ({sources.length})
          </div>
          {sources.map((s) => (
            <div
              key={s.id}
              className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div className="space-y-0.5">
                <div className="font-bold text-white flex items-center gap-2">
                  <span>{s.title}</span>
                  <Badge className="bg-slate-800 text-cyan-300 text-[10px]">
                    v{s.version} · {s.collection}
                  </Badge>
                  <Badge
                    className={
                      s.pipelineStage === "quarantined"
                        ? "bg-rose-600 text-white text-[10px]"
                        : s.isStale
                          ? "bg-amber-500/20 text-amber-300 text-[10px]"
                          : "bg-emerald-500/20 text-emerald-300 text-[10px]"
                    }
                  >
                    {s.pipelineStage.toUpperCase()}
                    {s.isStale ? " · STALE" : ""}
                  </Badge>
                </div>
                {s.quarantineReason && (
                  <div className="text-rose-300 flex items-center gap-1">
                    <ShieldAlert className="h-3 w-3" />
                    {s.quarantineReason}
                  </div>
                )}
              </div>
              {s.hasRollback && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleRollback(s.id)}
                  className="h-7 text-xs border-slate-700"
                >
                  <RotateCcw className="h-3 w-3 mr-1" />
                  Rollback v{s.version - 1}
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OrchestratorSkillsCodingPanel() {
  const [specialists, setSpecialists] = useState<SpecialistItem[]>([]);
  const [providerRegistry, setProviderRegistry] = useState<ProviderIntelItem[]>([]);
  const [runs, setRuns] = useState<OrchestrationRunItem[]>([]);
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [templates, setTemplates] = useState<WorkflowTemplateItem[]>([]);

  const [goalInput, setGoalInput] = useState(
    "Inspect Personal Intelligence architecture and summarize security posture."
  );
  const [selectedTemplate, setSelectedTemplate] = useState("security_threat_review");
  const [inspectPath, setInspectPath] = useState("src/lib/personal-intelligence/orchestrator.ts");
  const [inspectOutput, setInspectOutput] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [orchRes, skillRes] = await Promise.all([
        adminFetch<{
          specialists: SpecialistItem[];
          providerRegistry: ProviderIntelItem[];
          runs: OrchestrationRunItem[];
        }>("/api/v1/admin/alamin-ai/orchestrator"),
        adminFetch<{
          skills: SkillItem[];
          workflowTemplates: WorkflowTemplateItem[];
        }>("/api/v1/admin/alamin-ai/skill-registry"),
      ]);
      setSpecialists(orchRes.data.specialists ?? []);
      setProviderRegistry(orchRes.data.providerRegistry ?? []);
      setRuns(orchRes.data.runs ?? []);
      setSkills(skillRes.data.skills ?? []);
      setTemplates(skillRes.data.workflowTemplates ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (active) await loadAll();
    })();
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleDispatchGoal = async () => {
    if (!goalInput.trim()) return;
    setBusy(true);
    try {
      await adminFetch("/api/v1/admin/alamin-ai/orchestrator", {
        method: "POST",
        body: JSON.stringify({
          action: "run",
          goal: goalInput,
          workflowTemplate: selectedTemplate,
        }),
      });
      await loadAll();
      toast.success("Bounded Specialist Orchestration Run recorded.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Orchestration failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDecideRun = async (runId: string, decision: "approve" | "reject") => {
    try {
      await adminFetch("/api/v1/admin/alamin-ai/orchestrator", {
        method: "POST",
        body: JSON.stringify({ action: "decide", runId, decision }),
      });
      await loadAll();
      toast.success(`Run ${decision}d.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Decision failed");
    }
  };

  const handleInspectCode = async () => {
    setBusy(true);
    try {
      const env = await adminFetch<{ result: { path?: string; excerpt?: string; entries?: unknown } }>(
        "/api/v1/admin/alamin-ai/orchestrator",
        {
          method: "POST",
          body: JSON.stringify({ action: "coding_inspect", path: inspectPath }),
        }
      );
      setInspectOutput(
        env.data.result.excerpt || JSON.stringify(env.data.result.entries, null, 2)
      );
      toast.success("Allowlisted file inspected.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Blocked by Coding Sandbox path policy");
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSkill = async (slug: string, decision: "approve" | "reject" | "rollback") => {
    try {
      await adminFetch("/api/v1/admin/alamin-ai/skill-registry", {
        method: "PATCH",
        body: JSON.stringify({ slug, decision }),
      });
      await loadAll();
      toast.success(`Skill ${slug}: ${decision}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Skill review failed");
    }
  };

  return (
    <div className="space-y-4 text-slate-100">
      {/* Orchestrator Runner + Coding Agent Path Allowlist Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
            <Layers className="h-4 w-4" />
            Central Orchestrator &amp; 9 Reusable Workflows
          </div>
          <select
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value)}
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} [{t.trustBoundary}]
              </option>
            ))}
          </select>
          <Textarea
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            rows={2}
            className="bg-slate-900 border-slate-700 text-xs"
          />
          <Button
            type="button"
            disabled={busy}
            onClick={() => void handleDispatchGoal()}
            className="bg-amber-600 hover:bg-amber-500 text-white text-xs"
          >
            <Play className="h-3.5 w-3.5 mr-1" />
            Dispatch Least-Privilege Specialist
          </Button>

          <div className="space-y-1.5 pt-2 max-h-[200px] overflow-y-auto">
            {runs.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-cyan-300">{r.selectedSpecialists.join(", ")}</span>
                  <Badge className="bg-slate-800 text-emerald-300">{r.status}</Badge>
                </div>
                <div className="font-semibold text-white">{r.goalSummary}</div>
                <div className="text-slate-400">{r.outputSummary}</div>
                {r.status === "awaiting_approval" && (
                  <div className="flex gap-2 pt-1">
                    <Button
                      size="sm"
                      onClick={() => void handleDecideRun(r.id, "approve")}
                      className="h-6 text-[11px] bg-emerald-600 text-white"
                    >
                      Approve &amp; Resume
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleDecideRun(r.id, "reject")}
                      className="h-6 text-[11px] text-rose-300"
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-purple-300">
            <Code2 className="h-4 w-4" />
            Authorized Coding Agent Workspace (`.env` &amp; Shell Blocked)
          </div>
          <p className="text-xs text-slate-400">
            Inspects only allowlisted repository paths (`src/`, `tests/`, `docs/`, `prisma/`) and stages proposed diffs in detached `/tmp` git worktrees.
          </p>
          <div className="flex gap-2">
            <Input
              value={inspectPath}
              onChange={(e) => setInspectPath(e.target.value)}
              placeholder="Relative repo path (e.g. src/lib/agent/identity.ts)"
              className="bg-slate-900 border-slate-700 font-mono text-xs"
            />
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void handleInspectCode()}
              className="bg-purple-600 hover:bg-purple-500 text-white text-xs"
            >
              <GitBranch className="h-3.5 w-3.5 mr-1" />
              Inspect
            </Button>
          </div>
          {inspectOutput && (
            <pre className="rounded-xl bg-slate-900 border border-slate-800 p-3 font-mono text-[11px] text-slate-200 max-h-[210px] overflow-auto">
              {inspectOutput}
            </pre>
          )}
        </div>
      </div>

      {/* 13 Specialist Agents + Versioned Skill Registry + Provider Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2 max-h-[340px] overflow-y-auto">
          <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            13 Privilege-Separated Specialists (`alaminn-agent`)
          </div>
          {specialists.map((sp) => (
            <div key={sp.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">{sp.name}</span>
                <Badge className="bg-slate-800 text-[10px]">
                  {sp.allowedInPublic ? "PUBLIC+OWNER" : "OWNER ONLY"}
                </Badge>
              </div>
              <div className="text-[11px] text-slate-400">{sp.responsibility}</div>
              <div className="font-mono text-[10px] text-cyan-300 mt-0.5">
                tools: {sp.allowedTools.join(", ")}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2 max-h-[340px] overflow-y-auto">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <Wrench className="h-3.5 w-3.5" />
            Versioned Skill Registry ({skills.length})
          </div>
          {skills.map((sk) => (
            <div key={sk.slug} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  {sk.name} <span className="font-mono text-[10px] text-slate-400">v{sk.version}</span>
                </span>
                <Badge
                  className={
                    sk.approvalStatus === "active"
                      ? "bg-emerald-500/20 text-emerald-300 text-[10px]"
                      : "bg-amber-500/20 text-amber-300 text-[10px]"
                  }
                >
                  {sk.approvalStatus.toUpperCase()}
                </Badge>
              </div>
              <div className="text-[11px] text-slate-400">{sk.description}</div>
              {sk.approvalStatus === "staged" && sk.securityReviewStatus !== "quarantined" && (
                <div className="flex gap-1.5 pt-1">
                  <Button
                    size="sm"
                    onClick={() => void handleReviewSkill(sk.slug, "approve")}
                    className="h-6 text-[10px] bg-emerald-600 text-white"
                  >
                    Approve Skill
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleReviewSkill(sk.slug, "reject")}
                    className="h-6 text-[10px] text-rose-300"
                  >
                    Reject
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2 max-h-[340px] overflow-y-auto">
          <div className="flex items-center gap-1.5 text-xs font-bold text-teal-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Model, Voice &amp; Avatar Provider Matrix
          </div>
          {providerRegistry.map((pr) => (
            <div key={pr.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs space-y-0.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-white truncate">{pr.name}</span>
                <Badge
                  className={
                    pr.credentialConfigured
                      ? "bg-emerald-500/20 text-emerald-300 text-[10px]"
                      : "bg-slate-800 text-amber-300 text-[10px]"
                  }
                >
                  {pr.availabilityStatus}
                </Badge>
              </div>
              <div className="font-mono text-[10px] text-cyan-300">
                {pr.category} · {pr.modelIdentifier}
              </div>
              <div className="text-[11px] text-slate-400">{pr.notes}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
