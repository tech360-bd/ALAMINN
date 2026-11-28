"use client";

import { useEffect, useState } from "react";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Policy = { groupCreation: "open" | "moderator_only" | "closed"; defaultJoinPolicy: "open" | "approval"; privateGroupsDiscoverable: boolean; moderateNewPostsByDefault: boolean; maxGroupsPerUser: number; maxPostLength: number; maxCommentLength: number; blockedWords: string[] };
type Report = { id: string; groupId: string | null; targetUserId: string | null; reason: string; details: string | null; status: string; createdAt: string; reporter: { name: string; email: string } | null; group: { id: string; name: string } | null; post: { id: string; body: string; status: string } | null; comment: { id: string; body: string; status: string; postId: string } | null };
export default function CommunityAdminPage() {
  const [role, setRole] = useState("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [status, setStatus] = useState("open");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const canSettings = role === "SUPER_ADMIN" || role === "OWNER";

  async function loadReports() {
    const env = await adminFetch<Report[]>(`/api/v1/admin/community/reports?status=${encodeURIComponent(status)}&pageSize=50`);
    setReports(env.data);
  }
  async function load() {
    setError("");
    try {
      const dashboard = await adminFetch<{ session: { role: string } }>("/api/v1/admin/dashboard");
      setRole(dashboard.data.session.role);
      await loadReports();
      if (["SUPER_ADMIN", "OWNER"].includes(dashboard.data.session.role)) {
        const p = await adminFetch<Policy>("/api/v1/admin/community/settings"); setPolicy(p.data);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load moderation data."); }
  }
  useEffect(() => { void Promise.resolve().then(load); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function savePolicy() {
    if (!policy) return; setBusy(true); setError(""); setNotice("");
    try { await adminFetch("/api/v1/admin/community/settings", { method: "PUT", body: JSON.stringify(policy) }); setNotice("Community policy saved."); }
    catch (e) { setError(e instanceof Error ? e.message : "Save failed."); } finally { setBusy(false); }
  }
  async function decide(report: Report, action: string) {
    const status = action === "dismiss" ? "dismissed" : action === "actioned" ? "actioned" : "reviewed";
    const moderationAction = action === "hide_target" || action === "lock_group" ? action : "none";
    try { await adminFetch(`/api/v1/admin/community/reports/${report.id}`, { method: "PATCH", body: JSON.stringify({ status, action: moderationAction }) }); setNotice("Report reviewed."); await loadReports(); }
    catch (e) { setError(e instanceof Error ? e.message : "Decision failed."); }
  }
  return <div className="space-y-6"><div><h1 className="text-2xl font-bold">Community moderation</h1><p className="text-sm text-muted-foreground">Review first-party group reports and configure group creation, joining, privacy, and moderation defaults. UMC remains separate.</p></div>{error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {canSettings && policy && <section className="space-y-4 rounded-xl border bg-white p-5"><h2 className="font-semibold">Community policy</h2><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm">Group creation<select className="h-10 w-full rounded-md border px-2" value={policy.groupCreation} onChange={(e) => setPolicy({ ...policy, groupCreation: e.target.value as Policy["groupCreation"] })}><option value="open">Any active account</option><option value="moderator_only">Community moderators only</option><option value="closed">Closed</option></select></label><label className="space-y-1 text-sm">New group join default<select className="h-10 w-full rounded-md border px-2" value={policy.defaultJoinPolicy} onChange={(e) => setPolicy({ ...policy, defaultJoinPolicy: e.target.value as Policy["defaultJoinPolicy"] })}><option value="open">Open join</option><option value="approval">Moderator approval</option></select></label><label className="space-y-1 text-sm">Maximum active groups owned<Input type="number" min={1} max={100} value={policy.maxGroupsPerUser} onChange={(e) => setPolicy({ ...policy, maxGroupsPerUser: Number(e.target.value) })} /></label><label className="space-y-1 text-sm">Maximum post length<Input type="number" min={100} max={30000} value={policy.maxPostLength} onChange={(e) => setPolicy({ ...policy, maxPostLength: Number(e.target.value) })} /></label><label className="space-y-1 text-sm">Maximum comment length<Input type="number" min={100} max={10000} value={policy.maxCommentLength} onChange={(e) => setPolicy({ ...policy, maxCommentLength: Number(e.target.value) })} /></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={policy.privateGroupsDiscoverable} onChange={(e) => setPolicy({ ...policy, privateGroupsDiscoverable: e.target.checked })} />Private groups are discoverable by default</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={policy.moderateNewPostsByDefault} onChange={(e) => setPolicy({ ...policy, moderateNewPostsByDefault: e.target.checked })} />New groups require post approval by default</label><label className="block space-y-1 text-sm">Blocked words (one per line)<Textarea value={policy.blockedWords.join("\n")} onChange={(e) => setPolicy({ ...policy, blockedWords: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} /></label><Button onClick={savePolicy} disabled={busy}>{busy ? "Saving…" : "Save policy"}</Button></section>}
    <section className="space-y-4 rounded-xl border bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Member reports</h2><p className="text-xs text-muted-foreground">Hiding content keeps its record and moderation history.</p></div><select className="h-10 rounded-md border px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); }}><option value="open">Open</option><option value="reviewed">Reviewed</option><option value="actioned">Actioned</option><option value="dismissed">Dismissed</option><option value="all">All</option></select></div><Button size="sm" variant="outline" onClick={() => loadReports().catch((e) => setError(String(e)))}>Refresh reports</Button><div className="space-y-3">{reports.map((report) => <article key={report.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{report.reason} · {report.status}</strong><span className="text-xs text-muted-foreground">{fmtDate(report.createdAt)}</span></div><p className="mt-1 text-xs text-muted-foreground">{report.group?.name || "Group"} · reported by {report.reporter?.name || "member"}{report.reporter?.email ? ` (${report.reporter.email})` : ""}</p>{report.details && <p className="mt-2 text-sm">{report.details}</p>}<blockquote className="mt-2 rounded bg-muted p-3 text-sm">{report.comment?.body || report.post?.body || (report.targetUserId ? "Report about a member" : "Group report")}</blockquote><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => decide(report, "reviewed")}>Mark reviewed</Button>{report.comment ? <Button size="sm" variant="outline" onClick={() => decide(report, "hide_target")}>Hide comment</Button> : report.post ? <Button size="sm" variant="outline" onClick={() => decide(report, "hide_target")}>Hide post</Button> : null}{report.group && <Button size="sm" variant="outline" onClick={() => decide(report, "lock_group")}>Lock group</Button>}<Button size="sm" variant="ghost" onClick={() => decide(report, "dismiss")}>Dismiss</Button></div></article>)}{reports.length === 0 && <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">No reports in this queue.</p>}</div></section>
  </div>;
}
