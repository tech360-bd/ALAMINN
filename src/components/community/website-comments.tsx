"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Comment = { id: string; parentId: string | null; body: string; authorName: string; isGuest: boolean; createdAt: string; replies: Comment[] };
type Envelope<T> = { success: boolean; message?: string; data?: T; errors?: unknown[] };

export function WebsiteComments({ contentType, slug }: { contentType: "article" | "cms"; slug: string }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [parentId, setParentId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [allowGuests, setAllowGuests] = useState(true);
  const [maxLength, setMaxLength] = useState(5000);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ contentType, slug });
    const response = await fetch(`/api/v1/public/comments?${params}`, { cache: "no-store" });
    const envelope = await response.json() as Envelope<{ comments: Comment[]; policy: { enabled: boolean; allowGuests?: boolean; maxLength?: number } }>;
    if (!response.ok || !envelope.success || !envelope.data) throw new Error(envelope.message || "Could not load comments.");
    setComments(envelope.data.comments);
    setEnabled(envelope.data.policy.enabled);
    setAllowGuests(envelope.data.policy.allowGuests !== false);
    setMaxLength(envelope.data.policy.maxLength || 5000);
  }, [contentType, slug]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => Promise.all([
      load().catch((e) => { if (active) setError(e instanceof Error ? e.message : "Could not load comments."); }),
      fetch("/api/v1/auth/session", { cache: "no-store" }).then(async (r) => {
        if (!r.ok) return null;
        const env = await r.json() as Envelope<{ user?: { name?: string } }>;
        return env.data?.user || null;
      }).catch(() => null),
    ])).then(([, user]) => { if (active) setSignedIn(!!user); });
    return () => { active = false; };
  }, [load]);

  async function submit(event: FormEvent, reply = false) {
    event.preventDefault();
    const text = reply ? replyText : body;
    if (!text.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/public/comments", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ contentType, slug, body: text, parentId: reply ? parentId : null, name, email, website }),
      });
      const envelope = await response.json() as Envelope<{ status: string; message: string }>;
      if (!response.ok || !envelope.success) throw new Error(envelope.message || "Comment could not be sent.");
      setNotice(envelope.data?.message || envelope.message || "Comment received.");
      if (reply) { setReplyText(""); setParentId(null); } else setBody("");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Comment could not be sent."); }
    finally { setBusy(false); }
  }

  async function report(commentId: string) {
    try {
      const response = await fetch(`/api/v1/public/comments/${commentId}/report`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "other" }) });
      const envelope = await response.json() as Envelope<unknown>;
      if (!response.ok) throw new Error(envelope.message || "Report failed.");
      setNotice("Report sent to the moderation team.");
    } catch (e) { setError(e instanceof Error ? e.message : "Report failed."); }
  }

  if (!enabled) return null;
  const item = (comment: Comment) => (
    <div key={comment.id} className="rounded-xl border bg-background p-4">
      <div className="flex items-center justify-between gap-3 text-sm">
        <strong>{comment.authorName}</strong><span className="text-xs text-muted-foreground">{new Date(comment.createdAt).toLocaleString()}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{comment.body}</p>
      <div className="mt-2 flex gap-3 text-xs">
        {signedIn && comment.parentId === null && <button type="button" className="text-primary underline" onClick={() => { setParentId(comment.id); setReplyText(""); }}>Reply</button>}
        {signedIn && <button type="button" className="text-muted-foreground underline" onClick={() => report(comment.id)}>Report</button>}
      </div>
      {parentId === comment.id && (
        <form className="mt-3 space-y-2" onSubmit={(e) => submit(e, true)}>
          <Textarea value={replyText} maxLength={maxLength} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a reply" required />
          <div className="flex gap-2"><Button size="sm" type="submit" disabled={busy}>Reply</Button><Button size="sm" variant="outline" type="button" onClick={() => setParentId(null)}>Cancel</Button></div>
        </form>
      )}
      {comment.replies.length > 0 && <div className="mt-3 space-y-2 border-l-2 pl-3">{comment.replies.map((reply) => item(reply))}</div>}
    </div>
  );

  return (
    <section className="mt-14 border-t pt-8" aria-labelledby="website-comments-heading">
      <div className="mb-5 flex items-center justify-between gap-4"><div><h2 id="website-comments-heading" className="text-xl font-bold">Comments</h2><p className="text-sm text-muted-foreground">Keep discussion respectful. Guest submissions may be reviewed before appearing.</p></div><span className="rounded-full bg-muted px-3 py-1 text-xs">{comments.length} shown</span></div>
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {(signedIn || allowGuests) ? (
        <form className="mb-6 space-y-3 rounded-xl border bg-muted/20 p-4" onSubmit={(e) => submit(e)}>
          <label className="sr-only" aria-hidden="true">Leave this field empty<input tabIndex={-1} autoComplete="off" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          {!signedIn && <div className="grid gap-3 sm:grid-cols-2"><input className="h-10 rounded-md border bg-background px-3 text-sm" maxLength={100} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required /><input className="h-10 rounded-md border bg-background px-3 text-sm" type="email" maxLength={254} placeholder="Email (not shown publicly)" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>}
          <Textarea value={body} maxLength={maxLength} onChange={(e) => setBody(e.target.value)} placeholder="Add to the conversation…" required />
          <div className="flex items-center justify-between gap-4"><span className="text-xs text-muted-foreground">{body.length}/{maxLength} characters</span><Button disabled={busy}>{busy ? "Sending…" : "Post comment"}</Button></div>
        </form>
      ) : <p className="mb-6 rounded-xl border p-4 text-sm">Please <Link className="text-primary underline" href={`/community/sign-in?next=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname)}`}>sign in</Link> to comment.</p>}
      <div className="space-y-3">{comments.map(item)}{comments.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No approved comments yet.</p>}</div>
    </section>
  );
}
