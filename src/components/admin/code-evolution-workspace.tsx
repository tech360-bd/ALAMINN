"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/components/admin/lib";
import { PageHeader } from "@/components/admin/page-primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDraftLabel } from "@/lib/agent/evolvable/draft-label";
import type { CodeProposal } from "@/lib/agent/code-proposals";

const EXAMPLE = [{
  path: "src/lib/agent/evolvable/draft-label.ts",
  content: '/** Small, deliberately evolvable presentation helper. It has no authority or side effects. */\nexport function formatDraftLabel(fileCount: number): string {\n  return `${fileCount} file${fileCount === 1 ? "" : "s"} proposed for review`;\n}\n',
}];

type Result = { taskId: string; proposal: CodeProposal; replayed: boolean };
type Config = { enabled: boolean; model: string; connected: string };

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function CodeEvolutionWorkspace() {
  const [config, setConfig] = useState<Config | null>(null);
  const [objective, setObjective] = useState("");
  const [files, setFiles] = useState(JSON.stringify(EXAMPLE, null, 2));
  const [feedback, setFeedback] = useState("");
  const [delegated, setDelegated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const resultFiles = useRef<Array<{ path: string; content: string }>>([]);
  const attempt = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    let disposed = false;
    adminFetch<Config>("/api/v1/admin/ai-agent/code-proposals")
      .then(({ data }) => { if (!disposed) setConfig(data); })
      .catch((e: unknown) => { if (!disposed) setError(e instanceof Error ? e.message : "Unable to load local worker configuration."); });
    return () => { disposed = true; };
  }, []);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !delegated || !config?.enabled) return;
    setError("");
    setBusy(true);
    try {
      let source: unknown;
      try { source = JSON.parse(files); }
      catch { throw new Error("Files must be a JSON array of {path, content} objects."); }
      const body = { delegation: "ai_task.create_draft", objective, files: source, feedback };
      const key = JSON.stringify(body);
      if (!attempt.current || attempt.current.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const response = await adminFetch<Result>("/api/v1/admin/ai-agent/code-proposals", {
        method: "POST",
        body: JSON.stringify({ ...body, requestId: attempt.current.id }),
      });
      resultFiles.current = source as Array<{ path: string; content: string }>;
      setResult(response.data);
      setDelegated(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Code proposal failed.");
    } finally {
      setBusy(false);
    }
  }

  function refine() {
    if (!result) return;
    const original = resultFiles.current;
    // Keep unchanged source files, too. This only edits the form; it executes nothing.
    setFiles(JSON.stringify(original.map((file) => {
      const change = result.proposal.changes.find((entry) => entry.path === file.path);
      return { path: file.path, content: change?.content ?? file.content };
    }), null, 2));
    setFeedback("");
    setDelegated(false);
    setResult(null);
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Local code improvement" subtitle="Propose → review → test outside this worker → provide feedback → revise. No API fees; your hardware and electricity still have a cost." actions={<Link href="/admin/ai-agents">Back to AI Hub</Link>} />
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm space-y-2">
        <p className="font-semibold">Review-only worker, not autonomous super admin</p>
        <p>The only delegated admin action is saving a confidential AI task draft under your existing permissions. Code is never read from disk, executed, applied, deployed, or approved here. The normal chat agent remains read-only.</p>
        <p>Only paste code you are authorized to store in the platform database and share with staff who have AI-task viewing permissions. Do not paste credentials or personal data. This form sends it only to Ollama on the application server; there is no cloud fallback. The separate dashboard advice drawer uses the normal provider router and may use cloud services—do not paste private source there.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>CPU-first local worker</CardTitle>
          <CardDescription>{config ? `${config.enabled ? "Enabled" : "Disabled"} · ${config.model} · connectivity not checked` : "Loading configuration…"}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm space-y-2">
          <p>One generation per Node process, three files maximum, 12,000 source characters total, and a two-minute inference timeout. A small model may produce incorrect code or invalid output.</p>
          {config && !config.enabled && <p>Operator setup required: install a supported model in local Ollama, set AGENT_CODE_PROPOSALS_ENABLED=true, then restart the app. See docs/agent-platform/LOCAL-CODE-EVOLUTION.md.</p>}
          <p>Allowed paths: src/lib/agent/evolvable/*.ts, src/components/agent-evolvable/*.tsx, and tests/unit/agent-evolvable*.test.ts. Lowercase filenames only; no subdirectories. Authentication, authorization, the worker itself, infrastructure, and dependencies are outside scope.</p>
        </CardContent>
      </Card>
      <form onSubmit={(event) => void generate(event)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="code-objective">Improvement objective</Label>
          <Input id="code-objective" value={objective} minLength={10} maxLength={500} required disabled={busy} onChange={(event) => setObjective(event.target.value)} placeholder="For example: handle invalid file counts without changing the function signature" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="code-files">Explicit source files (JSON)</Label>
          <p className="text-xs text-muted-foreground">The starter is sample source, not a live repository read. Replace it with the exact current file contents before using a patch. All entries refer to existing files; adding or deleting files is not supported.</p>
          <Textarea id="code-files" className="min-h-60 font-mono text-xs" value={files} maxLength={60_000} disabled={busy} onChange={(event) => setFiles(event.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="code-feedback">Test feedback (optional, user-supplied and unverified)</Label>
          <Textarea id="code-feedback" value={feedback} maxLength={4_000} disabled={busy} onChange={(event) => setFeedback(event.target.value)} placeholder="Paste redacted failures from tests you ran in an isolated environment. No tests run inside this worker." />
        </div>
        <label className="flex gap-2 items-start text-sm">
          <input type="checkbox" checked={delegated} disabled={busy} onChange={(event) => setDelegated(event.target.checked)} />
          <span>I delegate saving this proposal and supplied source as an AI task draft in the platform database. This does not authorize code execution or application.</span>
        </label>
        <Button type="submit" disabled={busy || !delegated || !config?.enabled}>{busy ? "Generating locally…" : "Generate and save review draft"}</Button>
        {busy && <p role="status" className="text-sm">Local inference can take up to two minutes. If saving fails, retry without changing the input to reuse the request ID.</p>}
      </form>
      {error && <p role="alert" className="rounded border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle>{formatDraftLabel(result.proposal.changes.length)}</CardTitle>
            <CardDescription>Task {result.taskId} · {result.replayed ? "existing draft reused" : "draft saved"} · tests NOT RUN · code NOT APPLIED</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="whitespace-pre-wrap text-sm">{result.proposal.summary}</p>
            <div className="flex gap-2 flex-wrap">
              <Button type="button" variant="outline" disabled={busy} onClick={() => download(`${result.taskId}.patch`, result.proposal.patch, "text/plain")}>Download review patch</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => download(`${result.taskId}.json`, JSON.stringify(result.proposal, null, 2), "application/json")}>Download manifest</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={refine}>Use proposal for next iteration</Button>
            </div>
            <pre className="max-h-[32rem] overflow-auto rounded bg-muted p-4 text-xs">{result.proposal.patch}</pre>
            <p className="text-sm font-medium">Suggested checks (untrusted suggestions, never automatically executed)</p>
            <ul className="list-disc pl-5 text-sm">{result.proposal.suggestedChecks.map((check, index) => <li key={index}>{check}</li>)}</ul>
            <p className="text-sm text-muted-foreground">Review every line and the original-content hashes. Test only in an isolated, credential-free workspace. Passing tests and approving an AI task do not apply this patch; an authorized human must apply and deploy it separately.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
