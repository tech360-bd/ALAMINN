"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { PageHeader, EmptyState } from "@/components/admin/page-primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

type Account = { id: string; displayName: string; platform: string; status: string; capabilities: string | null; hasToken: boolean; webhookVerified: boolean; tokenExpiresAt?: string | null };
type SocialMessage = { id: string; providerMessageId: string | null; direction: string; kind: string; senderId: string | null; senderName: string | null; body: string; deliveryStatus: string; createdAt: string };
type Row = { id: string; platform: string; kind: string; participantName: string | null; participantId: string; externalThreadId: string; externalContextId: string | null; contextUrl: string | null; contextTitle: string | null; status: string; priority: string; assignedUserId: string | null; labels: string | null; unreadCount: number; lastMessageAt: string; account: Account; messages: SocialMessage[] };
type Detail = Row & { decisions: { id: string; decision: string; reason: string | null; finalText: string | null; draft: string | null; createdAt: string }[]; audit: { id: string; action: string; actorId: string | null; meta: string | null; createdAt: string }[] };
const STATUS_FILTERS = ["unread", "pending", "resolved", "escalated", "all"];
const PLATFORM_FILTERS = ["all", "facebook", "instagram"];

function parseLabels(value: string | null): string[] {
  try { const parsed = JSON.parse(value || "[]") as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []; } catch { return []; }
}
function parseCapabilities(value: string | null): string[] {
  try { const parsed = JSON.parse(value || "[]") as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []; } catch { return []; }
}

export default function SocialCommentsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selected, setSelected] = useState<Detail | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("unread");
  const [platform, setPlatform] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [priority, setPriority] = useState("all");
  const [reply, setReply] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    const params = new URLSearchParams({ status, platform, pageSize: "50" });
    if (accountId !== "all") params.set("accountId", accountId);
    if (priority !== "all") params.set("priority", priority);
    if (query.trim()) params.set("q", query.trim());
    const env = await adminFetch<{ items: Row[]; accounts: Account[] }>(`/api/v1/admin/social/comments?${params}`);
    setRows(env.data.items); setAccounts(env.data.accounts);
    if (selected && !env.data.items.some((item) => item.id === selected.id)) setSelected(null);
  }, [accountId, platform, priority, query, selected, status]);

  useEffect(() => { void Promise.resolve().then(load).catch((e) => setError(e instanceof Error ? e.message : "Could not load social comments.")); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async () => {
    setBusy(true);
    try { await load(); if (selected) await open(selected.id); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not refresh the comment center."); }
    finally { setBusy(false); }
  }, [load, selected]);

  async function open(id: string) {
    const env = await adminFetch<Detail>(`/api/v1/admin/social/comments/${id}`);
    setSelected(env.data); setReply(""); setLabelInput(parseLabels(env.data.labels).join(", "));
  }

  async function action(body: Record<string, unknown>, successMessage?: string) {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const env = await adminFetch<{ sent?: boolean; status?: string; error?: string | null }>(`/api/v1/admin/social/comments/${selected.id}`, { method: "POST", body: JSON.stringify(body) });
      setNotice(env.message || successMessage || "Updated.");
      await Promise.all([load(), open(selected.id)]);
      return env;
    } catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(false); }
  }

  async function sendReply() {
    const text = reply.trim();
    if (!text) return;
    const response = await action({ action: "send", text });
    if (response?.data?.sent) setNotice("Reply sent and confirmed by the provider.");
    else if (response?.message) {
      setNotice(response.message);
      if (response.data?.error) setError(response.data.error);
    }
  }

  async function saveLabels() {
    const labels = [...new Set(labelInput.split(",").map((label) => label.trim()).filter(Boolean))];
    await action({ action: "labels", labels }, "Labels saved.");
  }

  const selectedCapabilities = useMemo(() => parseCapabilities(selected?.account.capabilities ?? null), [selected]);
  const replySupported = !!selected && (selected.platform === "facebook" || selected.platform === "instagram") && selectedCapabilities.includes("comments");
  const accountReady = !!selected && selected.account.status === "connected" && selected.account.hasToken && (!selected.account.tokenExpiresAt || new Date(selected.account.tokenExpiresAt).getTime() > Date.now());

  return <div className="space-y-5">
    <PageHeader title="Social Comment Center" subtitle="Provider-delivered Facebook and Instagram comments, replies, and mentions. Public replies are sent through the connected provider API; UMC messages and Website Comments are separate." />
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3">
      <label className="space-y-1 text-xs">Queue<select className="block h-10 min-w-32 rounded-md border bg-white px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}>{STATUS_FILTERS.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="space-y-1 text-xs">Platform<select className="block h-10 min-w-32 rounded-md border bg-white px-3 text-sm" value={platform} onChange={(event) => setPlatform(event.target.value)}>{PLATFORM_FILTERS.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="space-y-1 text-xs">Connected account<select className="block h-10 max-w-56 rounded-md border bg-white px-3 text-sm" value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="all">All accounts</option>{accounts.filter((account) => account.platform === "facebook" || account.platform === "instagram").map((account) => <option key={account.id} value={account.id}>{account.displayName} · {account.platform}</option>)}</select></label>
      <label className="space-y-1 text-xs">Priority<select className="block h-10 min-w-32 rounded-md border bg-white px-3 text-sm" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="all">All priorities</option>{["low", "normal", "high", "urgent"].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="min-w-48 flex-1 space-y-1 text-xs">Search<Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Comment text, participant, post…" onKeyDown={(event) => { if (event.key === "Enter") void refresh(); }} /></label>
      <Button variant="outline" onClick={() => void refresh()} disabled={busy}>{busy ? "Loading…" : "Apply filters"}</Button>
    </div>

    <div className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.4fr)]">
      <section aria-label="Social comment threads" className="space-y-2">
        {rows.map((row) => <button key={row.id} type="button" onClick={() => open(row.id).catch((e) => setError(e instanceof Error ? e.message : "Could not load thread."))} className={`w-full rounded-xl border bg-white p-4 text-left hover:border-primary ${selected?.id === row.id ? "border-primary ring-1 ring-primary" : ""}`}>
          <div className="flex items-start justify-between gap-2"><span className="font-semibold">{row.participantName || row.participantId}</span><Badge variant="outline">{row.platform}</Badge></div>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{row.messages[0]?.body || row.contextTitle || "No comment text"}</p>
          <p className="mt-2 text-xs text-muted-foreground">{row.kind} · {row.account.displayName} · {row.status} · {row.priority}{row.unreadCount ? ` · ${row.unreadCount} unread` : ""}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{fmtDate(row.lastMessageAt)}</p>
        </button>)}
        {rows.length === 0 && <EmptyState message="No social comments in this queue. Confirm that Facebook or Instagram webhooks are subscribed and the account is connected." />}
      </section>

      <section className="min-w-0 rounded-xl border bg-white p-4">
        {!selected ? <div className="py-12"><EmptyState message="Select a comment thread to review its context, history, and provider reply options." /></div> : <div className="space-y-4">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"><div><h2 className="text-lg font-semibold">{selected.participantName || selected.participantId}</h2><p className="text-xs text-muted-foreground">{selected.platform} · {selected.account.displayName} · {selected.kind} · thread {selected.externalThreadId}</p>{selected.externalContextId && <p className="mt-1 text-xs text-muted-foreground">Context ID: {selected.externalContextId}</p>}</div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void action({ action: "mark_read" })}>Mark read</Button><select aria-label="Thread status" className="h-9 rounded-md border bg-white px-2 text-xs" value={selected.status} onChange={(event) => void action({ action: "status", status: event.target.value })}>{["unread", "pending", "resolved", "escalated"].map((value) => <option key={value}>{value}</option>)}</select></div></header>
          {selected.contextUrl && <a href={selected.contextUrl} target="_blank" rel="noreferrer" className="inline-block text-sm text-primary underline">Open original post or comment on {selected.platform}</a>}
          {selected.contextTitle && <div className="rounded-lg bg-muted/60 p-3 text-sm"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Webhook comment context</span><p className="whitespace-pre-wrap">{selected.contextTitle}</p></div>}
          <div className="flex flex-wrap items-center gap-2"><label className="text-xs">Priority<select className="ml-2 h-8 rounded-md border bg-white px-2" value={selected.priority} onChange={(event) => void action({ action: "priority", priority: event.target.value })}>{["low", "normal", "high", "urgent"].map((value) => <option key={value}>{value}</option>)}</select></label><span className="text-xs text-muted-foreground">Account: {selected.account.status}{selected.account.hasToken ? " · token stored" : " · no token"}{selected.account.webhookVerified ? " · webhook verified" : ""}</span></div>
          <div className="space-y-2">{selected.messages.map((message) => <article key={message.id} className={`rounded-lg p-3 ${message.direction === "outbound" ? "ml-6 bg-blue-50" : "mr-6 bg-slate-50"}`}><div className="flex justify-between gap-2"><span className="text-xs font-semibold">{message.direction === "outbound" ? "Your page" : message.senderName || selected.participantName || "Social user"}</span><span className="text-[10px] text-muted-foreground">{message.kind} · {message.deliveryStatus} · {fmtDate(message.createdAt)}</span></div><p className="mt-2 whitespace-pre-wrap text-sm">{message.body}</p>{message.direction === "outbound" && message.deliveryStatus === "failed" && <Button className="mt-2" size="sm" variant="outline" disabled={busy} onClick={() => { if (window.confirm("The provider may have accepted the previous request even though confirmation failed. Retrying can create a duplicate public reply. Continue?")) void action({ action: "retry", messageId: message.id, confirmPossibleDuplicate: true }); }}>Retry with duplicate-risk confirmation</Button>}</article>)}</div>
          {selected.decisions.length > 0 && <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Reply and moderation audit</summary><div className="mt-2 space-y-2">{selected.decisions.map((decision) => <p key={decision.id} className="text-xs text-muted-foreground">{fmtDate(decision.createdAt)} · {decision.decision}{decision.reason ? ` · ${decision.reason}` : ""}{decision.finalText ? ` · ${decision.finalText}` : decision.draft ? ` · ${decision.draft}` : ""}</p>)}{selected.audit.map((event) => <p key={event.id} className="text-xs text-muted-foreground">{fmtDate(event.createdAt)} · {event.action} · {event.meta || ""}</p>)}</div></details>}
          <div className="space-y-2 border-t pt-3"><label className="block text-sm font-semibold" htmlFor="social-comment-reply">Public reply</label><Textarea id="social-comment-reply" value={reply} onChange={(event) => setReply(event.target.value)} maxLength={8000} placeholder="Write a public provider reply…" disabled={!replySupported || !accountReady || busy} /><div className="flex flex-wrap items-center justify-between gap-2"><p className="max-w-xl text-xs text-muted-foreground">{!replySupported ? "This platform or account does not advertise comment-reply support." : !accountReady ? "Connect the account and add a valid provider token before sending." : "This creates a public reply through the provider API. It does not send through UMC or WhatsApp."}</p><Button disabled={!reply.trim() || !replySupported || !accountReady || busy} onClick={() => void sendReply()}>{busy ? "Working…" : "Send public reply"}</Button></div>
            {selected.platform === "instagram" && selected.kind === "mention" && <p className="text-xs text-amber-700">Instagram media mentions may not be replyable with the public comment-reply endpoint. The API will report unsupported or not confirmed without marking delivery successful.</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t pt-3"><label className="flex-1 space-y-1 text-xs">Labels (comma-separated)<Input value={labelInput} onChange={(event) => setLabelInput(event.target.value)} placeholder="support, lead, follow-up" /></label><Button size="sm" variant="outline" onClick={() => void saveLabels()} disabled={busy}>Save labels</Button><div className="w-full text-xs text-muted-foreground">{parseLabels(selected.labels).length ? `Saved labels: ${parseLabels(selected.labels).join(", ")}` : "No labels"}</div></div>
        </div>}
      </section>
    </div>
  </div>;
}
