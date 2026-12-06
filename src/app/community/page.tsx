"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SectionImage } from "@/components/site/sections/section-primitives";
import { PAGE_IMAGES } from "@/lib/section-images";

type Group = { id: string; slug: string; name: string; description: string; visibility: string; joinPolicy: string; status: string; memberCount: number | null; postCount: number | null; membership: { role: string; status: string } | null };
type Envelope<T> = { success: boolean; message?: string; data?: T };

export default function CommunityPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [query, setQuery] = useState("");
  const [session, setSession] = useState<{ name: string; role: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [joinPolicy, setJoinPolicy] = useState("open");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const response = await fetch(`/api/v1/community/groups?${params}`, { cache: "no-store" });
    const envelope = await response.json() as Envelope<{ groups: Group[] }>;
    if (!response.ok || !envelope.success) throw new Error(envelope.message || "Could not load groups.");
    setGroups(envelope.data?.groups || []);
  }, [query]);

  useEffect(() => {
    fetch("/api/v1/auth/session", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return null;
      const env = await response.json() as Envelope<{ user: { name: string; role: string } }>;
      return env.data?.user || null;
    }).then(setSession).catch(() => setSession(null));
  }, []);
  useEffect(() => { load().catch((e) => setError(e instanceof Error ? e.message : "Could not load groups.")); }, [load]);

  async function createGroup(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/v1/community/groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, description, visibility, joinPolicy }) });
      const env = await response.json() as Envelope<{ group: Group }>;
      if (!response.ok || !env.success || !env.data) throw new Error(env.message || "Could not create group.");
      window.location.assign(`/community/groups/${env.data.group.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create group."); }
    finally { setBusy(false); }
  }

  async function join(group: Group) {
    setError(""); setMessage("");
    try {
      const response = await fetch(`/api/v1/community/groups/${group.id}/membership`, { method: "POST" });
      const env = await response.json() as Envelope<{ status: string }>;
      if (!response.ok || !env.success) throw new Error(env.message || "Unable to join.");
      setMessage(env.message || "Membership updated."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to join."); }
  }

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <header className="border-b bg-white/90"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4">
        <div><Link href="/" className="text-sm font-semibold text-orange-700">ALAMINN</Link><h1 className="text-2xl font-bold">Community</h1></div>
        <nav className="flex flex-wrap items-center gap-2"><Link href="/community/settings" className="rounded-md px-3 py-2 text-sm hover:bg-muted">Privacy</Link>{session ? <span className="hidden text-sm text-muted-foreground sm:inline">{session.name}</span> : <Link href={`/community/sign-in?next=${encodeURIComponent("/community")}`}><Button size="sm" variant="outline">Sign in</Button></Link>}<Button size="sm" onClick={() => setShowCreate((value) => !value)} disabled={!session}>Create group</Button></nav>
      </div></header>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <section className="mb-8 grid gap-6 rounded-2xl bg-slate-900 p-6 text-white sm:p-8 lg:grid-cols-12 lg:items-center lg:gap-10"><div className="lg:col-span-8"><p className="text-sm font-semibold uppercase tracking-widest text-orange-300">Ideas, together</p><h2 className="mt-2 text-3xl font-bold">Find your people. Build something useful.</h2><p className="mt-2 max-w-2xl text-sm text-slate-300">Public groups are visible to signed-in members. Private-group content is available only to approved members. UMC chats and channels remain separate.</p></div><div className="lg:col-span-4"><SectionImage {...PAGE_IMAGES.communityHero} dark priority sizes="(max-width: 1023px) 100vw, 300px" /></div></section>
        {!session && <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm"><span>Sign in with an ALAMINN member account to join groups and participate.</span><Link href={`/community/sign-in?next=${encodeURIComponent("/community")}`} className="font-semibold text-blue-800 underline">Sign in</Link></div>}
        {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}{message && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700" role="status">{message}</p>}
        {showCreate && <form onSubmit={createGroup} className="mb-8 grid gap-3 rounded-xl border bg-white p-5 md:grid-cols-2"><div className="md:col-span-2"><h3 className="font-semibold">Create a community group</h3><p className="text-xs text-muted-foreground">You become the owner and first moderator. Group posts stay separate from UMC messages.</p></div><Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Group name" required minLength={3} /><select className="h-10 rounded-md border bg-background px-3 text-sm" value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="public">Public</option><option value="private">Private</option></select><Textarea className="md:col-span-2" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} placeholder="What is this group for?" /><select className="h-10 rounded-md border bg-background px-3 text-sm" value={joinPolicy} onChange={(e) => setJoinPolicy(e.target.value)}><option value="open">Anyone can join</option><option value="approval">Moderator approval required</option><option value="closed">Joining closed</option></select><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create group"}</Button></div></form>}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Discover groups</h2><p className="text-sm text-muted-foreground">Search public groups and discoverable private groups.</p></div><Input className="max-w-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search groups…" /></div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{groups.map((group) => <article key={group.id} className="flex flex-col rounded-xl border bg-white p-5 shadow-sm"><div className="flex items-start justify-between gap-2"><h3 className="text-lg font-semibold">{group.name}</h3><span className="rounded-full bg-muted px-2 py-1 text-[11px] capitalize">{group.visibility}</span></div><p className="mt-2 min-h-12 text-sm text-muted-foreground">{group.description || "A member-led group."}</p><p className="mt-3 text-xs text-muted-foreground">{group.memberCount === null ? "Members only" : `${group.memberCount} members`} · {group.postCount === null ? "Private feed" : `${group.postCount} posts`}</p><div className="mt-4 flex gap-2">{group.membership?.status === "active" ? <Link className="flex-1" href={`/community/groups/${group.id}`}><Button className="w-full">Open group</Button></Link> : group.membership?.status === "requested" ? <Button className="flex-1" variant="secondary" disabled>Request pending</Button> : session ? <Button className="flex-1" onClick={() => join(group)}>{group.joinPolicy === "approval" || group.visibility === "private" ? "Request to join" : "Join group"}</Button> : <Link className="flex-1" href={`/community/sign-in?next=${encodeURIComponent(`/community/groups/${group.id}`)}`}><Button className="w-full" variant="outline">Sign in to join</Button></Link>}{group.visibility === "public" && <Link href={`/community/groups/${group.id}`}><Button variant="outline">Preview</Button></Link>}</div></article>)}{groups.length === 0 && <p className="col-span-full rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No groups match this search.</p>}</div>
      </div>
    </main>
  );
}
