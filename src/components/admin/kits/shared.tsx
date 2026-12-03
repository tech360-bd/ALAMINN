"use client";
import { cloneElement, useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, RefreshCw, AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type KitDoc = { id: string; kind: string; title: string; content: string; metadata: string | null; updatedAt: string };
export function useKitResource<T>(url: string, interval?: number) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  const refresh = useCallback(async (quiet = false) => { if (!quiet) setLoading(true); try { const r = await adminFetch<T>(url); setData(r.data); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Could not load data."); } finally { setLoading(false); } }, [url]);
  useEffect(() => { let active = true; void refresh(); const timer = interval ? window.setInterval(() => { if (active && document.visibilityState === "visible") void refresh(true); }, interval) : undefined; return () => { active = false; if (timer) clearInterval(timer); }; }, [refresh, interval]);
  return { data, setData, error, loading, refresh };
}
export function KitHeading({ title, description, badge, children, level = "h1" }: { title: string; description: string; badge?: string; children?: React.ReactNode; level?: "h1" | "h2" }) {
  // level="h2": the section sits under a workspace heading, which owns the h1.
  const Heading = level;
  return (
    <div className="mb-7">
      {level === "h1" && (
        <Link href="/admin" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-5">
          <ArrowLeft className="size-3.5" /> Command Center
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <Heading className={level === "h1" ? "type-page-title" : "type-section"}>{title}</Heading>
            {badge && (
              <span className="rounded-full bg-blue-50 text-blue-700 border border-blue-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider dark:bg-blue-950 dark:text-blue-200 dark:border-blue-900">
                {badge}
              </span>
            )}
          </div>
          <p className="type-secondary text-muted-foreground mt-2 max-w-2xl">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
    </div>
  );
}
export function Panel({ title, description, actions, children, className }: { title?: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) { return <section className={cn("rounded-xl border bg-card shadow-sm overflow-hidden", className)}>{title && <div className="px-5 py-4 border-b flex flex-wrap justify-between items-center gap-3"><div><h2 className="font-semibold text-sm">{title}</h2>{description && <p className="text-xs text-muted-foreground mt-1">{description}</p>}</div>{actions}</div>}{children}</section>; }
export function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "error" | "success" | "warning" }) { const Icon = tone === "error" ? AlertCircle : tone === "success" ? CheckCircle2 : Info; return <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-xs leading-relaxed", tone === "error" ? "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/30 dark:text-red-200" : tone === "success" ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-200" : tone === "warning" ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-200" : "bg-blue-50 text-blue-800 border-blue-100 dark:bg-blue-950/30 dark:text-blue-200")}><Icon className="size-4 shrink-0 mt-0.5" /><div>{children}</div></div>; }
export function KitLoading() { return <div className="flex items-center justify-center min-h-64 gap-3 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" /> Loading workspace…</div>; }
export function KitError({ message, retry }: { message: string; retry?: () => void }) { return <Notice tone="error"><div className="flex items-center justify-between gap-4">{message}{retry && <Button variant="outline" size="sm" onClick={retry}><RefreshCw className="size-3.5" /> Retry</Button>}</div></Notice>; }
export function EmptyKit({ icon: Icon = Info, title, description, children }: { icon?: typeof Info; title: string; description: string; children?: React.ReactNode }) { return <div className="text-center px-6 py-14"><div className="mx-auto mb-4 rounded-xl bg-muted size-12 flex items-center justify-center"><Icon className="size-5 text-muted-foreground" /></div><h3 className="font-semibold text-sm">{title}</h3><p className="text-xs text-muted-foreground mt-2 max-w-sm mx-auto leading-relaxed">{description}</p>{children && <div className="mt-5 flex justify-center gap-2">{children}</div>}</div>; }
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactElement<{ id?: string }>; className?: string }) { const id = useId(); return <div className={cn("space-y-1.5", className)}><label htmlFor={id} className="block text-xs font-semibold">{label}</label>{cloneElement(children, { id })}{hint && <p className="text-[11px] text-muted-foreground leading-relaxed">{hint}</p>}</div>; }

export function SelectField({ value, onChange, options, className, disabled, label }: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; className?: string; disabled?: boolean; label?: string }) { return <select aria-label={label} className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-50", className)} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>; }
export function StatusBadge({ status }: { status: string }) { const green = ["published", "sent", "won", "active", "resolved", "confirmed", "pass"].includes(status); const amber = ["draft", "pending", "queued", "scheduled", "paused", "warn", "open"].includes(status); return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize border", green ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300" : amber ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300" : status === "failed" || status === "lost" || status === "fail" ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300" : "bg-muted text-muted-foreground")}>{status.replace(/-/g, " ")}</span>; }
export function Stat({ label, value, detail, icon: Icon }: { label: string; value: React.ReactNode; detail?: string; icon?: typeof Info }) { return <div className="rounded-xl border bg-card p-5 shadow-sm"><div className="flex justify-between items-center text-xs text-muted-foreground"><span>{label}</span>{Icon && <Icon className="size-4 text-blue-600" />}</div><div className="text-2xl font-bold tracking-tight mt-3">{value}</div>{detail && <p className="text-[11px] text-muted-foreground mt-2">{detail}</p>}</div>; }
export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) { const id = useId(); useEffect(() => { if (!open) return; const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", handler); const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.removeEventListener("keydown", handler); document.body.style.overflow = prev; }; }, [open, onClose]); if (!open) return null; return <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby={id} className={cn("bg-background rounded-xl border shadow-2xl w-full max-h-[90vh] overflow-y-auto", wide ? "max-w-2xl" : "max-w-lg")} onKeyDown={e => { if (e.key !== "Tab") return; const nodes = e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href]'); const first = nodes[0], last = nodes[nodes.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } }}><header className="sticky top-0 z-10 bg-background border-b px-5 py-4 flex justify-between items-center"><h2 id={id} className="font-semibold">{title}</h2><Button autoFocus variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog"><X className="size-4" /></Button></header><div className="p-5">{children}</div></section></div>; }
export function downloadText(filename: string, text: string, type = "text/plain") { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function errorMessage(e: unknown) { return e instanceof Error ? e.message : "Something went wrong. Please try again."; }
export function toLocalInput(iso: string | null | undefined) { if (!iso) return ""; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
export function fromLocalInput(value: string) { return value ? new Date(value).toISOString() : null; }
