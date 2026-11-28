"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Envelope<T> = { success: boolean; message?: string; data?: T };
type Privacy = { profileVisibility: "members" | "private"; allowMentions: boolean; allowNotifications: boolean };
type Block = { userId: string; name: string; createdAt: string };
export default function CommunitySettingsPage() {
  const [privacy, setPrivacy] = useState<Privacy | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const [p, b] = await Promise.all([fetch("/api/v1/community/me/privacy", { cache: "no-store" }), fetch("/api/v1/community/me/blocks", { cache: "no-store" })]);
    if (p.status === 401 || b.status === 401) { window.location.assign(`/community/sign-in?next=${encodeURIComponent("/community/settings")}`); return; }
    const pe = await p.json() as Envelope<Privacy>, be = await b.json() as Envelope<{ blocks: Block[] }>;
    if (!p.ok || !pe.data || !b.ok || !be.data) throw new Error(pe.message || be.message || "Settings could not be loaded.");
    setPrivacy(pe.data); setBlocks(be.data.blocks);
  }
  useEffect(() => { load().catch((e) => setError(e instanceof Error ? e.message : "Load failed.")); }, []);
  async function save() {
    if (!privacy) return;
    setBusy(true); setError(""); setNotice("");
    try { const response = await fetch("/api/v1/community/me/privacy", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(privacy) }); const env = await response.json() as Envelope<Privacy>; if (!response.ok || !env.data) throw new Error(env.message || "Save failed."); setPrivacy(env.data); setNotice("Privacy preferences saved."); }
    catch (e) { setError(e instanceof Error ? e.message : "Save failed."); } finally { setBusy(false); }
  }
  async function block(e: FormEvent) {
    e.preventDefault(); setError("");
    try { const response = await fetch("/api/v1/community/me/blocks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: targetId.trim() }) }); const env = await response.json() as Envelope<unknown>; if (!response.ok) throw new Error(env.message || "Block failed."); setTargetId(""); setNotice(env.message || "Member blocked."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Block failed."); }
  }
  async function unblock(userId: string) {
    try { const response = await fetch(`/api/v1/community/me/blocks?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }); const env = await response.json() as Envelope<unknown>; if (!response.ok) throw new Error(env.message || "Unblock failed."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unblock failed."); }
  }
  return <main className="min-h-screen bg-slate-50"><header className="border-b bg-white"><div className="mx-auto max-w-3xl px-4 py-4"><Link href="/community" className="text-sm text-orange-700">← Community</Link><h1 className="text-2xl font-bold">Community privacy</h1></div></header><div className="mx-auto max-w-3xl space-y-5 px-4 py-6">{error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}{privacy && <section className="space-y-4 rounded-xl border bg-white p-5"><h2 className="font-semibold">Profile and notification controls</h2><label className="flex items-center justify-between gap-4 text-sm"><span>Profile visibility</span><select className="h-10 rounded-md border bg-background px-3" value={privacy.profileVisibility} onChange={(e) => setPrivacy({ ...privacy, profileVisibility: e.target.value as Privacy["profileVisibility"] })}><option value="members">Visible to community members</option><option value="private">Show “Community member” to others</option></select></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={privacy.allowMentions} onChange={(e) => setPrivacy({ ...privacy, allowMentions: e.target.checked })} />Allow members to mention me</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={privacy.allowNotifications} onChange={(e) => setPrivacy({ ...privacy, allowNotifications: e.target.checked })} />Receive community notifications</label><Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button></section>}<section className="space-y-4 rounded-xl border bg-white p-5"><h2 className="font-semibold">Blocked members</h2><p className="text-sm text-muted-foreground">Blocked profiles and their content are filtered from your Community feeds. Blocking does not change UMC chat memberships.</p><form className="flex gap-2" onSubmit={block}><Input value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="Member user ID" required /><Button variant="outline">Block</Button></form><div className="divide-y">{blocks.map((item) => <div key={item.userId} className="flex items-center justify-between gap-3 py-3 text-sm"><span>{item.name}<span className="ml-2 text-xs text-muted-foreground">{item.userId}</span></span><Button size="sm" variant="outline" onClick={() => unblock(item.userId)}>Unblock</Button></div>)}{blocks.length === 0 && <p className="py-3 text-sm text-muted-foreground">No blocked members.</p>}</div></section><p className="text-xs text-muted-foreground">Profiles default to member-visible. Community data and UMC messages are kept in separate domains.</p></div></main>;
}
