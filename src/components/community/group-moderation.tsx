"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { fmtDate } from "@/components/admin/lib";

type Envelope<T> = { success: boolean; message?: string; data?: T; meta?: Record<string, unknown> };
type Group = { id: string; name: string; status: string; ownerId: string };
type Post = { id: string; authorId: string; authorName: string; body: string; status: string; createdAt: string; attachments: { filename: string }[] };
type Comment = { id: string; postId: string; authorId: string; authorName: string; body: string; status: string; createdAt: string; post: { id: string; body: string; status: string } };
type Report = { id: string; groupId: string | null; targetUserId: string | null; postId: string | null; commentId: string | null; reason: string; details: string | null; status: string; createdAt: string; post: { id: string; body: string; status: string } | null; comment: { id: string; body: string; status: string; postId: string } | null };
type Member = { userId: string; name: string; role: string; status: string; joinedAt: string };
type History = { id: string; actorId: string | null; action: string; targetType: string; targetId: string; details: string | null; createdAt: string };
type Tab = "reports" | "posts" | "comments" | "members" | "history";

export function CommunityGroupModeration({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [group, setGroup] = useState<Group | null>(null);
  const [membership, setMembership] = useState<{ role: string; status: string } | null>(null);
  const [viewerId, setViewerId] = useState("");
  const [canManagePlatform, setCanManagePlatform] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [tab, setTab] = useState<Tab>("reports");
  const [reportFilter, setReportFilter] = useState("open");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const api = useCallback(async <T,>(url: string, init?: RequestInit): Promise<Envelope<T>> => {
    const response = await fetch(url, { ...init, cache: "no-store" });
    const env = await response.json() as Envelope<T>;
    if (!response.ok || !env.success) throw new Error(env.message || `Request failed (${response.status}).`);
    return env;
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const groupEnv = await api<{ group: Group; membership: { role: string; status: string } | null; viewerId: string; canModerate: boolean; canManagePlatform: boolean }>(`/api/v1/community/groups/${groupId}`);
      if (!groupEnv.data?.canModerate) throw new Error("Group moderator permission required.");
      const [reportEnv, postEnv, commentEnv, memberEnv, historyEnv] = await Promise.all([
        api<{ reports: Report[] }>(`/api/v1/community/groups/${groupId}/reports?status=${encodeURIComponent(reportFilter)}`),
        api<{ posts: Post[] }>(`/api/v1/community/groups/${groupId}/posts?page=1&pageSize=50`),
        api<{ comments: Comment[] }>(`/api/v1/community/groups/${groupId}/comments?status=pending&page=1&pageSize=100`),
        api<{ members: Member[] }>(`/api/v1/community/groups/${groupId}/members`),
        api<{ history: History[] }>(`/api/v1/community/groups/${groupId}/history?page=1&pageSize=100`),
      ]);
      setGroup(groupEnv.data.group); setMembership(groupEnv.data.membership); setViewerId(groupEnv.data.viewerId); setCanManagePlatform(groupEnv.data.canManagePlatform);
      setReports(reportEnv.data?.reports || []); setPosts(postEnv.data?.posts.filter((post) => post.status === "pending") || []);
      setComments(commentEnv.data?.comments || []); setMembers(memberEnv.data?.members || []); setHistory(historyEnv.data?.history || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load group moderation.";
      if (message.toLowerCase().includes("authentication")) router.replace(`/community/sign-in?next=${encodeURIComponent(`/community/groups/${groupId}/moderation`)}`);
      else setError(message);
    } finally { setLoading(false); }
  }, [api, groupId, reportFilter, router]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function perform<T>(request: () => Promise<T>, message: string) {
    setBusy(true); setError(""); setNotice("");
    try { await request(); setNotice(message); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Moderation action failed."); }
    finally { setBusy(false); }
  }
  function decideReport(report: Report, decision: "reviewed" | "dismissed" | "hide_target" | "ban_member" | "lock_group") {
    const action = ["hide_target", "ban_member", "lock_group"].includes(decision) ? decision : "none";
    const status = decision === "dismissed" ? "dismissed" : action !== "none" ? "actioned" : "reviewed";
    return perform(() => api(`/api/v1/community/groups/${groupId}/reports/${report.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, action }) }), "Report decision saved.");
  }
  function postAction(postId: string, action: string) {
    return perform(() => api(`/api/v1/community/posts/${postId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }), `Post ${action}d.`);
  }
  function commentAction(commentId: string, action: string) {
    return perform(() => api(`/api/v1/community/comments/${commentId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }), `Comment ${action}d.`);
  }
  function memberAction(userId: string, action: string) {
    return perform(() => api(`/api/v1/community/groups/${groupId}/members`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, userId }) }), `Membership ${action}d.`);
  }
  function setGroupStatus(status: string) {
    return perform(() => api(`/api/v1/community/groups/${groupId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }), `Group ${status === "active" ? "unlocked" : status} .`);
  }

  const isOwner = membership?.role === "owner" || group?.ownerId === viewerId;
  const tabRows: { key: Tab; label: string; count: number }[] = [
    { key: "reports", label: "Reports", count: reports.length },
    { key: "posts", label: "Pending posts", count: posts.length },
    { key: "comments", label: "Pending comments", count: comments.length },
    { key: "members", label: "Members", count: members.filter((member) => member.status === "requested").length },
    { key: "history", label: "History", count: history.length },
  ];

  if (loading) return <main className="mx-auto max-w-6xl p-8 text-sm text-muted-foreground">Loading moderation queue…</main>;
  if (!group) return <main className="mx-auto max-w-6xl p-8"><Link href={`/community/groups/${groupId}`} className="text-sm underline">← Back to group</Link><p role="alert" className="mt-4 text-sm text-red-700">{error || "Group is not available or moderator access is required."}</p></main>;

  return <main className="min-h-screen bg-slate-50"><header className="border-b bg-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4"><div><Link href={`/community/groups/${groupId}`} className="text-xs font-semibold text-orange-700">← {group.name}</Link><h1 className="text-2xl font-bold">Group moderation</h1><p className="text-xs text-muted-foreground">Reports, member submissions, pending content, and group audit history.</p></div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full border px-2 py-1 text-xs">Group status: {group.status}</span>{(isOwner || canManagePlatform) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void setGroupStatus(group.status === "active" ? "locked" : "active")}>{group.status === "active" ? "Lock group" : "Unlock group"}</Button>}<Link href="/community"><Button size="sm" variant="outline">All groups</Button></Link></div></div></header>
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <div className="flex flex-wrap gap-2">{tabRows.map((item) => <Button key={item.key} size="sm" variant={tab === item.key ? "default" : "outline"} onClick={() => setTab(item.key)}>{item.label} · {item.count}</Button>)}<Button size="sm" variant="ghost" disabled={busy} onClick={() => void load()}>Refresh</Button></div>
      {tab === "reports" && <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Member reports</h2><select aria-label="Report status" className="h-9 rounded-md border bg-white px-3 text-sm" value={reportFilter} onChange={(event) => setReportFilter(event.target.value)}>{["open", "reviewed", "actioned", "dismissed", "all"].map((value) => <option key={value}>{value}</option>)}</select></div>{reports.map((report) => <article key={report.id} className="rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{report.reason} · {report.status}</strong><span className="text-xs text-muted-foreground">{fmtDate(report.createdAt)}</span></div>{report.details && <p className="mt-2 text-sm">{report.details}</p>}<blockquote className="mt-2 rounded bg-slate-50 p-3 text-sm">{report.comment?.body || report.post?.body || (report.targetUserId ? "Report about a member" : "Group report")}</blockquote><p className="mt-2 text-xs text-muted-foreground">{report.post ? `Post ${report.post.status}` : report.comment ? `Comment ${report.comment.status}` : report.targetUserId ? "Member report" : "Group report"}</p><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void decideReport(report, "reviewed")}>Mark reviewed</Button>{(report.postId || report.commentId) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void decideReport(report, "hide_target")}>Hide reported content</Button>}{report.targetUserId && <Button size="sm" variant="outline" disabled={busy} onClick={() => void decideReport(report, "ban_member")}>Ban member</Button>}{report.groupId && <Button size="sm" variant="outline" disabled={busy} onClick={() => void decideReport(report, "lock_group")}>Lock group</Button>}<Button size="sm" variant="ghost" disabled={busy} onClick={() => void decideReport(report, "dismissed")}>Dismiss</Button></div></article>)}{reports.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No reports in this queue.</p>}</section>}
      {tab === "posts" && <section className="space-y-3"><h2 className="font-semibold">Posts awaiting approval</h2>{posts.map((post) => <article key={post.id} className="rounded-xl border bg-white p-4"><div className="flex justify-between gap-3"><div><strong className="text-sm">{post.authorName}</strong><p className="text-xs text-muted-foreground">{fmtDate(post.createdAt)} · pending review</p></div><span className="text-xs text-muted-foreground">{post.attachments.length} attachment(s)</span></div><p className="mt-3 whitespace-pre-wrap text-sm">{post.body || "Attachment-only post"}</p><div className="mt-3 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void postAction(post.id, "approve")}>Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void postAction(post.id, "hide")}>Hide</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => void postAction(post.id, "delete")}>Delete</Button></div></article>)}{posts.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No posts awaiting approval.</p>}</section>}
      {tab === "comments" && <section className="space-y-3"><h2 className="font-semibold">Comments awaiting approval</h2>{comments.map((comment) => <article key={comment.id} className="rounded-xl border bg-white p-4"><div className="flex justify-between gap-3"><strong className="text-sm">{comment.authorName}</strong><span className="text-xs text-muted-foreground">{fmtDate(comment.createdAt)}</span></div><p className="mt-2 whitespace-pre-wrap text-sm">{comment.body}</p><p className="mt-2 line-clamp-2 text-xs text-muted-foreground">On: {comment.post.body}</p><div className="mt-3 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void commentAction(comment.id, "approve")}>Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void commentAction(comment.id, "hide")}>Hide</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => void commentAction(comment.id, "delete")}>Delete</Button></div></article>)}{comments.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No comments awaiting approval.</p>}</section>}
      {tab === "members" && <section className="space-y-3"><h2 className="font-semibold">Group members and join requests</h2>{members.map((member) => <article key={member.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"><div><strong className="text-sm">{member.name}</strong><p className="text-xs capitalize text-muted-foreground">{member.role} · {member.status} · joined/requested {fmtDate(member.joinedAt)}</p></div>{member.userId !== group.ownerId && <div className="flex flex-wrap gap-2">{member.status === "requested" && <Button size="sm" disabled={busy} onClick={() => void memberAction(member.userId, "approve")}>Approve request</Button>}{isOwner && member.status === "active" && member.role === "member" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void memberAction(member.userId, "promote")}>Make moderator</Button>}{isOwner && member.status === "active" && member.role === "moderator" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void memberAction(member.userId, "demote")}>Remove moderator</Button>}{member.status === "banned" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void memberAction(member.userId, "unban")}>Unban</Button> : member.status !== "removed" && <><Button size="sm" variant="ghost" disabled={busy} onClick={() => void memberAction(member.userId, "remove")}>Remove</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => void memberAction(member.userId, "ban")}>Ban</Button></>}</div>}</article>)}{members.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No members found.</p>}</section>}
      {tab === "history" && <section className="space-y-2"><h2 className="font-semibold">Moderation audit history</h2>{history.map((event) => <article key={event.id} className="rounded-lg border bg-white p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{event.action}</strong><span className="text-xs text-muted-foreground">{fmtDate(event.createdAt)}</span></div><p className="mt-1 text-xs text-muted-foreground">{event.targetType} · {event.targetId}{event.actorId ? ` · actor ${event.actorId}` : " · system"}</p>{event.details && <p className="mt-1 break-words text-xs text-muted-foreground">{event.details}</p>}</article>)}{history.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No moderation history has been recorded yet.</p>}</section>}
    </div>
  </main>;
}
