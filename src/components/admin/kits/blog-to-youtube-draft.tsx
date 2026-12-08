"use client";

import { useState } from "react";
import { BookOpenText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "./shared";

interface ArticleOption { id: string; title: string; summary: string; body: string; status: string; visibility: string; }
export interface GeneratedPackage { document: { id: string; title: string; content: string; metadata: string | null }; youtubeTitle: string; description: string; tags: string[]; runtimeSeconds: number; }

export default function BlogToYouTubeDraft({ onGenerated }: { onGenerated: (value: GeneratedPackage) => void }) {
  const [open, setOpen] = useState(false);
  const [articles, setArticles] = useState<ArticleOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [targetSeconds, setTargetSeconds] = useState(60);

  async function show() {
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const response = await adminFetch<ArticleOption[]>("/api/v1/admin/articles?status=all&pageSize=100");
      setArticles(response.data.filter((item) => item.body?.trim().length >= 120));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Blog articles could not be loaded.");
    } finally { setLoading(false); }
  }

  async function generate(article: ArticleOption) {
    setBusy(true);
    setError("");
    try {
      const response = await adminFetch<GeneratedPackage>("/api/v1/admin/youtube/script-drafts", {
        method: "POST",
        body: JSON.stringify({ articleId: article.id, targetSeconds, ownerConfirmed: true }),
      });
      onGenerated(response.data);
      setOpen(false);
      toast.success("YouTube title, description and storyboard saved as a production draft. No video was rendered or uploaded.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The production draft could not be generated.");
    } finally { setBusy(false); }
  }

  return <>
    <Button variant="outline" onClick={() => void show()}><BookOpenText className="size-4" />Blog → YouTube draft</Button>
    <Modal open={open} onClose={() => !busy && setOpen(false)} title="Create a YouTube production draft from Blog" wide>
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground">The AI uses the selected ALAMINN Blog article to create a video title, description, tags and timed storyboard. This is pre-production only—not a rendered video, upload, or publication.</p>
        <label className="flex items-center gap-3 text-sm">Target runtime
          <Input aria-label="Target video runtime in seconds" type="number" min={15} max={600} value={targetSeconds} onChange={(event) => setTargetSeconds(Math.max(15, Math.min(600, Number(event.target.value) || 60)))} className="w-28" /> seconds
        </label>
        {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading Blog articles…</p>}
        {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        {!loading && !error && articles.length === 0 && <p className="text-sm text-muted-foreground">No articles with enough content are available in the current page.</p>}
        <ul className="max-h-[45vh] overflow-y-auto divide-y rounded-md border">
          {articles.map((article) => <li key={article.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1"><p className="font-medium text-sm truncate">{article.title}</p><p className="text-xs text-muted-foreground line-clamp-2">{article.summary}</p><p className="text-[10px] text-muted-foreground">{article.status} · {article.visibility}</p></div>
            <Button size="sm" disabled={busy || loading} onClick={() => void generate(article)}>{busy ? <><Loader2 className="size-3.5 animate-spin" />Working…</> : "Create draft"}</Button>
          </li>)}
        </ul>
        <div className="flex justify-end"><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Close</Button></div>
      </div>
    </Modal>
  </>;
}
