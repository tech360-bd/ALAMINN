"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Member = { userId: string; name: string; role: string; joinedAt: string };
type Group = { id: string; name: string; description: string; visibility: string; joinPolicy: string; postsModerated: boolean; status: string; memberCount: number; postCount: number };
type Poll = { id: string; question: string; endsAt: string | null; options: { id: string; text: string; count: number; voted: boolean }[] };
type Post = { id: string; authorId: string; authorName: string; body: string; status: string; pinnedAt: string | null; locked: boolean; sharedPost: { id: string; body: string; authorId: string } | null; createdAt: string; attachments: { id: string; filename: string; mimeType: string; size: number; url: string }[]; poll: Poll | null; reactions: { emoji: string; count: number }[]; myReaction: string | null; bookmarked: boolean; commentCount: number };
type Comment = { id: string; parentId: string | null; authorId: string; authorName: string; body: string; status: string; createdAt: string; replies: Comment[] };
type Envelope<T> = { success: boolean; message?: string; data?: T; meta?: Record<string, unknown> };
const EMOJIS = ["👍", "❤️", "😂", "😮", "🙏", "🎉"];

export function CommunityGroupView({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [membership, setMembership] = useState<{ role: string; status: string } | null>(null);
  const [viewerId, setViewerId] = useState("");
  const [canPost, setCanPost] = useState(false);
  const [canModerate, setCanModerate] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]);
  const [body, setBody] = useState("");
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [mentions, setMentions] = useState<string[]>([]);
  const [files, setFiles] = useState<FileList | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, Comment[]>>({});
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [replyTo, setReplyTo] = useState<{ postId: string; commentId: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const api = useCallback(async <T,>(url: string, init?: RequestInit): Promise<Envelope<T>> => {
    const response = await fetch(url, { ...init, cache: "no-store" });
    const envelope = await response.json() as Envelope<T>;
    if (!response.ok || !envelope.success) throw new Error(envelope.message || `Request failed (${response.status}).`);
    return envelope;
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const groupEnv = await api<{ group: Group; membership: { role: string; status: string } | null; viewerId: string; canPost: boolean; canModerate: boolean; members: Member[] }>(`/api/v1/community/groups/${groupId}`);
      setGroup(groupEnv.data!.group); setMembership(groupEnv.data!.membership); setViewerId(groupEnv.data!.viewerId); setCanPost(groupEnv.data!.canPost); setCanModerate(groupEnv.data!.canModerate); setMembers(groupEnv.data!.members);
      const postEnv = await api<{ posts: Post[] }>(`/api/v1/community/groups/${groupId}/posts?page=1&pageSize=20`);
      setPosts(postEnv.data?.posts || []);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load this group.";
      if (message.toLowerCase().includes("authentication")) router.replace(`/community/sign-in?next=${encodeURIComponent(`/community/groups/${groupId}`)}`);
      else setError(message);
    } finally { setLoading(false); }
  }, [api, groupId, router]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function join() {
    try { const result = await api<{ status: string }>(`/api/v1/community/groups/${groupId}/membership`, { method: "POST" }); setNotice(result.message || "Membership updated."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to join."); }
  }
  async function leave() {
    try { await api(`/api/v1/community/groups/${groupId}/membership`, { method: "DELETE" }); setNotice("You left the group."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to leave."); }
  }
  async function createPost(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("body", body); form.set("pollQuestion", pollQuestion); form.set("pollOptions", JSON.stringify(pollOptions.filter((x) => x.trim()))); form.set("mentions", JSON.stringify(mentions));
      if (files) for (const file of Array.from(files)) form.append("files", file);
      const result = await api<{ post: Post }>(`/api/v1/community/groups/${groupId}/posts`, { method: "POST", body: form });
      setNotice(result.message || "Post created."); setBody(""); setPollQuestion(""); setPollOptions(["", ""]); setMentions([]); setFiles(null);
      const fileInput = document.getElementById("community-files") as HTMLInputElement | null; if (fileInput) fileInput.value = "";
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Post could not be created."); }
    finally { setBusy(false); }
  }
  async function action(postId: string, value: string, extra: Record<string, unknown> = {}) {
    setError("");
    try { await api(`/api/v1/community/posts/${postId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: value, ...extra }) }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
  }
  async function react(postId: string, emoji: string, commentId?: string) {
    try {
      const post = posts.find((item) => item.id === postId);
      if (!commentId && post?.myReaction === emoji) await api(`/api/v1/community/posts/${postId}/reactions`, { method: "DELETE" });
      else await api(`/api/v1/community/posts/${postId}/reactions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ emoji, ...(commentId ? { commentId } : {}) }) });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Reaction failed."); }
  }
  async function bookmark(post: Post) {
    try { await api(`/api/v1/community/posts/${post.id}/bookmark`, { method: post.bookmarked ? "DELETE" : "POST" }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Bookmark failed."); }
  }
  async function share(post: Post) {
    try { await api(`/api/v1/community/posts/${post.id}/share`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetGroupId: groupId, body: "" }) }); setNotice("Post shared to this group."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Share failed."); }
  }
  async function vote(post: Post, optionId: string) {
    try { await api(`/api/v1/community/posts/${post.id}/poll-vote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ optionId }) }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Vote failed."); }
  }
  async function loadComments(postId: string) {
    try { const result = await api<{ comments: Comment[] }>(`/api/v1/community/posts/${postId}/comments`); setCommentsByPost((old) => ({ ...old, [postId]: result.data?.comments || [] })); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load comments."); }
  }
  async function addComment(e: FormEvent, postId: string) {
    e.preventDefault(); const text = commentText[postId] || ""; const reply = replyTo?.postId === postId ? replyTo.commentId : null;
    try {
      const result = await api(`/api/v1/community/posts/${postId}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: text, parentId: reply }) });
      setNotice(result.message || "Comment posted."); setCommentText((old) => ({ ...old, [postId]: "" })); setReplyTo(null); await loadComments(postId); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Comment failed."); }
  }
  async function report(type: "post" | "comment", targetId: string) {
    try { const result = await api("/api/v1/community/reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetType: type, targetId, reason: "other" }) }); setNotice(result.message || "Report submitted."); }
    catch (e) { setError(e instanceof Error ? e.message : "Report failed."); }
  }
  async function removePost(post: Post) {
    if (window.confirm("Delete this post? It will be hidden, not permanently erased.")) await action(post.id, "delete");
  }

  if (loading) return <main className="mx-auto max-w-5xl p-8 text-sm text-muted-foreground">Loading community group…</main>;
  if (!group) return <main className="mx-auto max-w-5xl p-8"><Link href="/community" className="text-sm underline">← All groups</Link><p className="mt-4 text-red-700">{error || "Group not found or you do not have access."}</p></main>;
  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b bg-white"><div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4"><div><Link href="/community" className="text-xs font-semibold text-orange-700">← Community</Link><h1 className="text-2xl font-bold">{group.name}</h1><p className="text-xs text-muted-foreground">{group.visibility} group · {group.memberCount} members · {group.postCount} posts</p></div><div className="flex gap-2">{membership?.status === "active" && <Button variant="outline" size="sm" onClick={leave}>Leave</Button>}{!membership || membership.status !== "active" ? <Button size="sm" onClick={join}>{membership?.status === "requested" ? "Request pending" : group.joinPolicy === "approval" || group.visibility === "private" ? "Request to join" : "Join group"}</Button> : <Link href="/community/settings"><Button size="sm" variant="outline">Privacy</Button></Link>}</div></div></header>
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="space-y-4">
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}{notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700" role="status">{notice}</p>}
          {canPost && <form onSubmit={createPost} className="space-y-3 rounded-xl border bg-white p-4 shadow-sm"><div><h2 className="font-semibold">Share with the group</h2><p className="text-xs text-muted-foreground">Text, private attachments, polls, and mentions are supported.</p></div><Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={12000} placeholder="What would you like to share?" /><div className="grid gap-2 sm:grid-cols-2"><Input value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} placeholder="Poll question (optional)" maxLength={200} /><div className="space-y-2">{pollOptions.map((option, index) => <Input key={index} value={option} onChange={(e) => setPollOptions((old) => old.map((x, i) => i === index ? e.target.value : x))} placeholder={`Poll option ${index + 1}`} maxLength={120} />)}{pollOptions.length < 6 && <button type="button" className="text-xs text-primary underline" onClick={() => setPollOptions((old) => [...old, ""])}>Add option</button>}</div></div>{members.length > 0 && <label className="block space-y-1 text-xs"><span>Notify group members by mentioning them (optional)</span><select multiple value={mentions} onChange={(e) => setMentions(Array.from(e.target.selectedOptions, (option) => option.value))} className="min-h-20 w-full rounded-md border bg-background p-2">{members.filter((member) => member.role !== "owner" || member.userId).map((member) => <option key={member.userId} value={member.userId}>{member.name} · {member.role}</option>)}</select></label>}<div className="flex flex-wrap items-center justify-between gap-3"><label className="text-xs text-muted-foreground">Attach files (max 5, 10 MB each)<input id="community-files" type="file" multiple className="mt-1 block max-w-full text-xs" onChange={(e) => setFiles(e.target.files)} /></label><Button disabled={busy}>{busy ? "Publishing…" : "Publish"}</Button></div>{group.postsModerated && <p className="text-xs text-amber-700">New posts in this group are reviewed before publication.</p>}</form>}
          {!canPost && membership?.status === "requested" && <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">Your membership request is awaiting moderator approval.</p>}
          {posts.map((post) => <article key={post.id} className="rounded-xl border bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold">{post.authorName}{post.pinnedAt && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">Pinned</span>}</p><p className="text-xs text-muted-foreground">{new Date(post.createdAt).toLocaleString()} · {post.status}{post.locked ? " · comments locked" : ""}</p></div><div className="flex flex-wrap gap-1">{canModerate && <><Button size="sm" variant="ghost" onClick={() => action(post.id, post.pinnedAt ? "unpin" : "pin")}>{post.pinnedAt ? "Unpin" : "Pin"}</Button><Button size="sm" variant="ghost" onClick={() => action(post.id, post.locked ? "unlock" : "lock")}>{post.locked ? "Unlock" : "Lock"}</Button>{post.status === "pending" && <Button size="sm" onClick={() => action(post.id, "approve")}>Approve</Button>}{post.status === "hidden" && <Button size="sm" onClick={() => action(post.id, "restore")}>Restore</Button>}</>}{post.status !== "deleted" && post.authorId !== viewerId && <Button size="sm" variant="ghost" onClick={() => report("post", post.id)}>Report</Button>}{(canModerate || post.authorId === viewerId) && post.status !== "deleted" && <Button size="sm" variant="ghost" onClick={() => removePost(post)}>Delete</Button>}</div></div>
            {post.status === "hidden" && <p className="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-900">Hidden by a moderator.</p>}{post.status !== "hidden" && <>
              {post.body && <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{post.body}</p>}
              {post.sharedPost && <div className="mt-3 rounded-lg border-l-4 border-blue-300 bg-blue-50 p-3 text-sm"><p className="text-xs font-semibold text-blue-900">Shared post</p><p className="mt-1 whitespace-pre-wrap">{post.sharedPost.body || "Attachment or poll post"}</p></div>}
              {post.attachments.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{post.attachments.map((file) => <a key={file.id} href={file.url} className="rounded-lg border bg-slate-50 px-3 py-2 text-xs underline" target="_blank" rel="noreferrer">{file.filename} · {Math.ceil(file.size / 1024)} KB</a>)}</div>}
              {post.poll && <div className="mt-4 rounded-lg border bg-slate-50 p-3"><p className="font-medium">{post.poll.question}</p><div className="mt-2 space-y-2">{post.poll.options.map((option) => <button type="button" key={option.id} onClick={() => vote(post, option.id)} className="flex w-full items-center justify-between rounded-md border bg-white px-3 py-2 text-left text-sm hover:border-blue-400"><span>{option.text}{option.voted && <span className="ml-2 text-xs text-emerald-700">Your vote</span>}</span><span className="text-xs text-muted-foreground">{option.count} votes</span></button>)}</div></div>}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">{EMOJIS.map((emoji) => { const count = post.reactions.find((item) => item.emoji === emoji)?.count || 0; return <Button key={emoji} variant={post.myReaction === emoji ? "default" : "outline"} size="sm" onClick={() => react(post.id, emoji)}>{emoji} {count || ""}</Button>; })}<Button size="sm" variant="ghost" onClick={() => bookmark(post)}>{post.bookmarked ? "Saved" : "Save"}</Button><Button size="sm" variant="ghost" onClick={() => share(post)}>Share</Button><Button size="sm" variant="ghost" onClick={() => commentsByPost[post.id] ? setCommentsByPost((old) => { const copy = { ...old }; delete copy[post.id]; return copy; }) : loadComments(post.id)}>Comments · {post.commentCount}</Button></div>
              {commentsByPost[post.id] && <div className="mt-3 space-y-3 border-t pt-3">{commentsByPost[post.id].map((comment) => <div key={comment.id} className="rounded-lg bg-slate-50 p-3"><div className="flex justify-between gap-2"><strong className="text-xs">{comment.authorName}</strong><span className="text-[10px] text-muted-foreground">{new Date(comment.createdAt).toLocaleString()}</span></div><p className="mt-1 whitespace-pre-wrap text-sm">{comment.body}</p><div className="mt-1 flex gap-2"><button type="button" className="text-xs underline" onClick={() => setReplyTo({ postId: post.id, commentId: comment.id })}>Reply</button><button type="button" className="text-xs underline" onClick={() => react(post.id, "❤️", comment.id)}>❤️ React</button><button type="button" className="text-xs underline" onClick={() => report("comment", comment.id)}>Report</button></div>{comment.replies.map((reply) => <div key={reply.id} className="ml-4 mt-2 border-l-2 pl-3"><strong className="text-xs">{reply.authorName}</strong><p className="mt-1 whitespace-pre-wrap text-sm">{reply.body}</p></div>)}</div>)}<form className="flex gap-2" onSubmit={(e) => addComment(e, post.id)}><Textarea className="min-h-10" value={commentText[post.id] || ""} onChange={(e) => setCommentText((old) => ({ ...old, [post.id]: e.target.value }))} placeholder={replyTo?.postId === post.id ? "Write a reply…" : "Write a comment…"} required maxLength={4000} /><Button type="submit" size="sm">Send</Button></form>{replyTo?.postId === post.id && <button type="button" className="text-xs underline" onClick={() => setReplyTo(null)}>Cancel reply</button>}</div>}
            </>}</article>)}
          {posts.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-muted-foreground">No posts in this group yet.</p>}
        </section>
        <aside className="h-fit space-y-4"><section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">About this group</h2><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{group.description || "A member-led community space."}</p><div className="mt-3 text-xs text-muted-foreground">Visibility: {group.visibility}<br />Join policy: {group.joinPolicy}<br />Post review: {group.postsModerated ? "On" : "Off"}</div></section><section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Members {members.length ? `(${members.length})` : ""}</h2>{membership?.status === "active" ? <div className="mt-2 max-h-64 space-y-2 overflow-auto">{members.map((member) => <div key={member.userId} className="flex items-center justify-between gap-2 text-sm"><span>{member.name}</span><span className="text-[10px] capitalize text-muted-foreground">{member.role}</span></div>)}</div> : <p className="mt-2 text-xs text-muted-foreground">Join to view the member list.</p>}{canModerate && <Link className="mt-3 inline-block text-xs underline" href={`/community/groups/${groupId}/moderation`}>Moderation queue and history</Link>}</section><section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Safety</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Use report for content that violates community guidelines. Blocked accounts are hidden from your community feed.</p><Link href="/community/settings" className="mt-2 inline-block text-xs text-primary underline">Manage privacy and blocked members</Link></section></aside>
      </div>
    </main>
  );
}
