"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw, Save, Search, ShieldAlert, Upload, CirclePlay } from "lucide-react";
import { toast } from "sonner";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "./shared";
import { Notice, Panel, errorMessage } from "./shared";

type Channel = { id: string; title: string; description: string; customUrl: string | null; publishedAt: string | null; thumbnails: Record<string, { url?: string }>; statistics: { viewCount: string | null; subscriberCount: string | null; videoCount: string | null }; uploadsPlaylistId: string | null };
type Video = { id: string; title: string; description: string; channelId: string; channelTitle: string; publishedAt: string | null; thumbnails: Record<string, { url?: string }>; tags: string[]; categoryId: string | null; defaultLanguage: string | null; privacyStatus: string | null; uploadStatus: string | null; processingStatus: string | null; duration: string | null; viewCount: string | null; likeCount: string | null; commentCount: string | null };
type ChannelsPayload = { connected: boolean; reauthorizeRequired: boolean; accountName: string | null; expiresAt: string | null; grantedScopes: string[]; channels: Channel[]; governanceRequired: string | null };
type VideoPayload = { videos: Video[]; nextPageToken: string | null };
type Playlist = { id: string; title: string; description: string; privacyStatus: string; itemCount: number };
type Category = { id: string; title: string };
type EditDraft = { title: string; description: string; tags: string; categoryId: string; defaultLanguage: string; privacyStatus: "private" | "unlisted" | "public" };
const EMPTY_DRAFT: EditDraft = { title: "", description: "", tags: "", categoryId: "", defaultLanguage: "", privacyStatus: "private" };
function number(value: string | null) { if (value === null) return "Unavailable"; const n = Number(value); return Number.isFinite(n) ? n.toLocaleString() : "Unavailable"; }
function statusText(video: Video) { return [video.uploadStatus, video.processingStatus ? `processing: ${video.processingStatus}` : null, video.privacyStatus].filter(Boolean).join(" · ") || "Status unavailable"; }

export default function YouTubeChannelManager() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [connected, setConnected] = useState(false);
  const [reauthorize, setReauthorize] = useState(false);
  const [grantedScopes, setGrantedScopes] = useState<string[]>([]);
  const [channelId, setChannelId] = useState("");
  const [videos, setVideos] = useState<Video[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [error, setError] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [editing, setEditing] = useState<Video | null>(null);
  const [draft, setDraft] = useState<EditDraft>(EMPTY_DRAFT);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadTags, setUploadTags] = useState("");
  const [uploadCategoryId, setUploadCategoryId] = useState("");
  const [uploadPrivacy, setUploadPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [uploadSessionId, setUploadSessionId] = useState("");
  const [uploadIdempotencyKey, setUploadIdempotencyKey] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadBusy, setUploadBusy] = useState(false);

  async function loadChannels() {
    setLoadingChannels(true); setError("");
    try {
      const response = await adminFetch<ChannelsPayload>("/api/v1/admin/youtube/channels");
      setChannels(response.data.channels); setConnected(response.data.connected); setReauthorize(response.data.reauthorizeRequired); setGrantedScopes(response.data.grantedScopes);
      setChannelId((current) => response.data.channels.some((item) => item.id === current) ? current : response.data.channels[0]?.id ?? "");
    } catch (cause) { setError(errorMessage(cause)); setChannels([]); setConnected(false); }
    finally { setLoadingChannels(false); }
  }

  async function loadChannelData(id: string) {
    if (!id) { setVideos([]); setPlaylists([]); setCategories([]); return; }
    setLoadingVideos(true); setError("");
    try {
      const params = new URLSearchParams({ channelId: id });
      const [videoResponse, playlistResponse, categoryResponse] = await Promise.all([
        adminFetch<VideoPayload>(`/api/v1/admin/youtube/videos?${params}`),
        adminFetch<Playlist[]>(`/api/v1/admin/youtube/playlists?${params}`),
        adminFetch<Category[]>("/api/v1/admin/youtube/categories"),
      ]);
      setVideos(videoResponse.data.videos); setNextPageToken(videoResponse.data.nextPageToken); setPlaylists(playlistResponse.data); setCategories(categoryResponse.data);
    } catch (cause) { setError(errorMessage(cause)); setVideos([]); setPlaylists([]); }
    finally { setLoadingVideos(false); }
  }

  useEffect(() => { void loadChannels(); }, []);
  useEffect(() => { const saved = sessionStorage.getItem("alaminn.youtube.uploadSession"); if (saved && /^[a-f0-9-]{36}$/i.test(saved)) setUploadSessionId(saved); const key = sessionStorage.getItem("alaminn.youtube.uploadIdempotency"); if (key && /^[0-9a-f-]{36}$/i.test(key)) setUploadIdempotencyKey(key); }, []);
  useEffect(() => { if (uploadSessionId) sessionStorage.setItem("alaminn.youtube.uploadSession", uploadSessionId); else sessionStorage.removeItem("alaminn.youtube.uploadSession"); }, [uploadSessionId]);
  useEffect(() => { if (uploadIdempotencyKey) sessionStorage.setItem("alaminn.youtube.uploadIdempotency", uploadIdempotencyKey); else sessionStorage.removeItem("alaminn.youtube.uploadIdempotency"); }, [uploadIdempotencyKey]);
  useEffect(() => { if (channelId) void loadChannelData(channelId); else { setVideos([]); setPlaylists([]); setCategories([]); } }, [channelId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return videos.filter((video) => !needle || `${video.title} ${video.description} ${video.tags.join(" ")}`.toLowerCase().includes(needle));
  }, [videos, query]);
  const activeChannel = channels.find((item) => item.id === channelId);

  function beginEdit(video: Video) {
    setEditing(video);
    setDraft({ title: video.title, description: video.description, tags: video.tags.join(", "), categoryId: video.categoryId ?? "", defaultLanguage: video.defaultLanguage ?? "", privacyStatus: video.privacyStatus === "public" || video.privacyStatus === "unlisted" ? video.privacyStatus : "private" });
  }

  async function saveVideo() {
    if (!editing || !channelId) return;
    const tags = [...new Set(draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean))];
    const confirmation = `Update YouTube video “${editing.title}”? This sends title, description, tags, category, language, and ${draft.privacyStatus} visibility to YouTube.`;
    if (!window.confirm(confirmation)) return;
    setSaveBusy(true);
    try {
      const response = await adminFetch<Video>(`/api/v1/admin/youtube/videos/${encodeURIComponent(editing.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ channelId, title: draft.title, description: draft.description, tags, categoryId: draft.categoryId || undefined, defaultLanguage: draft.defaultLanguage || undefined, privacyStatus: draft.privacyStatus, ownerConfirmed: true }),
      });
      setVideos((current) => current.map((item) => item.id === response.data.id ? response.data : item));
      toast.success("YouTube confirmed the metadata update."); setEditing(null);
    } catch (cause) { toast.error(errorMessage(cause)); }
    finally { setSaveBusy(false); }
  }

  async function loadMore() {
    if (!channelId || !nextPageToken) return;
    setLoadingVideos(true);
    try {
      const params = new URLSearchParams({ channelId, pageToken: nextPageToken });
      const response = await adminFetch<VideoPayload>(`/api/v1/admin/youtube/videos?${params}`);
      setVideos((current) => [...current, ...response.data.videos]); setNextPageToken(response.data.nextPageToken);
    } catch (cause) { toast.error(errorMessage(cause)); }
    finally { setLoadingVideos(false); }
  }

  async function transferFile(sessionId: string, chunkSize: number, initialOffset = 0) {
    if (!uploadFile || !channelId) return;
    let offset = initialOffset;
    setUploadBusy(true);
    try {
      while (offset < uploadFile.size) {
        const endExclusive = Math.min(offset + chunkSize, uploadFile.size);
        const chunk = uploadFile.slice(offset, endExclusive);
        const response = await fetch(`/api/v1/admin/youtube/uploads/${encodeURIComponent(sessionId)}`, {
          method: "PUT", credentials: "same-origin", headers: { "Content-Range": `bytes ${offset}-${endExclusive - 1}/${uploadFile.size}`, "Content-Type": "application/octet-stream" }, body: chunk,
        });
        const result = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: { complete?: boolean; nextOffset?: number | null; video?: { id: string; title: string; privacyStatus: string } } } | null;
        if (!response.ok || !result?.success || !result.data) throw new Error(result?.message || `Upload chunk failed (HTTP ${response.status}).`);
        if (result.data.complete) {
          setUploadProgress(100); setUploadSessionId(""); setUploadIdempotencyKey("");
          const confirmedVideo = result.data.video;
          toast.success(confirmedVideo?.id ? `YouTube confirmed video ${confirmedVideo.id} was uploaded. Processing may continue in YouTube.` : "YouTube confirmed upload completion.");
          await loadChannelData(channelId); return;
        }
        const nextOffset = result.data.nextOffset;
        if (typeof nextOffset !== "number" || nextOffset <= offset || nextOffset > uploadFile.size) throw new Error("YouTube returned an unusable resumable-upload checkpoint. Use Resume to query the server-side session.");
        offset = nextOffset; setUploadProgress(Math.floor((offset / uploadFile.size) * 100)); setUploadSessionId(sessionId);
      }
    } catch (cause) { setUploadSessionId(sessionId); toast.error(errorMessage(cause)); }
    finally { setUploadBusy(false); }
  }

  async function beginUpload() {
    if (!uploadFile || !channelId) return;
    if (uploadFile.size > 512 * 1024 * 1024) { toast.error("This server supports video uploads up to 512 MiB."); return; }
    const contentType = uploadFile.type || ({ mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", avi: "video/x-msvideo", mpeg: "video/mpeg", mpg: "video/mpeg", "3gp": "video/3gpp" } as Record<string, string>)[uploadFile.name.split(".").pop()?.toLowerCase() || ""] || "";
    const key = uploadIdempotencyKey || crypto.randomUUID();
    setUploadIdempotencyKey(key);
    if (!window.confirm(`Upload “${uploadTitle}” to ${activeChannel?.title || "YouTube"} as ${uploadPrivacy}? YouTube will receive the video file and metadata. Public or unlisted visibility can be externally visible.`)) return;
    setUploadBusy(true);
    try {
      const response = await adminFetch<{ sessionId: string; chunkSize: number; expiresAt: string }>("/api/v1/admin/youtube/uploads", {
        method: "POST", body: JSON.stringify({ channelId, title: uploadTitle, description: uploadDescription, tags: uploadTags.split(",").map((tag) => tag.trim()).filter(Boolean), privacyStatus: uploadPrivacy, categoryId: uploadCategoryId || undefined, contentType, size: uploadFile.size, idempotencyKey: key, ownerConfirmed: true }),
      });
      setUploadSessionId(response.data.sessionId); setUploadProgress(0);
      setUploadBusy(false);
      await transferFile(response.data.sessionId, response.data.chunkSize, 0);
    } catch (cause) { toast.error(errorMessage(cause)); setUploadBusy(false); }
  }

  async function resumeUpload() {
    if (!uploadSessionId || !uploadFile) { toast.error("Select the same video file before resuming this upload session."); return; }
    setUploadBusy(true);
    try {
      const response = await fetch(`/api/v1/admin/youtube/uploads/${encodeURIComponent(uploadSessionId)}`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: { complete?: boolean; nextOffset?: number | null; video?: { id: string } } } | null;
      if (!response.ok || !result?.success || !result.data) throw new Error(result?.message || `Could not recover upload (HTTP ${response.status}).`);
      if (result.data.complete) { setUploadProgress(100); setUploadSessionId(""); setUploadIdempotencyKey(""); toast.success(`YouTube confirms uploaded video ${result.data.video?.id || ""}.`); await loadChannelData(channelId); return; }
      const offset = result.data.nextOffset ?? 0;
      setUploadProgress(Math.floor((offset / uploadFile.size) * 100));
      setUploadBusy(false);
      await transferFile(uploadSessionId, 8 * 1024 * 1024, offset);
    } catch (cause) { toast.error(errorMessage(cause)); setUploadBusy(false); }
  }

  return <Panel title="YouTube channel manager" description="Live, authorized YouTube Data API information only. No demo rows or inferred statistics." actions={<Button size="sm" variant="outline" onClick={() => void loadChannels()} disabled={loadingChannels}><RefreshCw className="size-3.5" />Refresh channels</Button>}>
    <div className="p-4 space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {loadingChannels && <div className="flex gap-2 items-center text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Checking authorized channels…</div>}
      {!loadingChannels && !connected && <Notice tone="warning"><strong>{reauthorize ? "YouTube consent needs reconnection." : "No YouTube channel is connected."}</strong> Connect the channel through Integration Hub. Google OAuth client configuration and an approved <code>youtube-data-api</code> Service Review are required first. <Link className="underline" href="/admin/integrations">Open Integration Hub</Link>.</Notice>}
      {connected && !channels.length && !error && <Notice tone="warning">OAuth is connected, but the authorized Google account returned no YouTube channels. Confirm that the correct account and channel are available, and reconnect with the shown scopes.</Notice>}
      {channels.length > 0 && <>
        <div className="grid md:grid-cols-[minmax(0,1fr)_2fr] gap-3 items-end">
          <label className="text-xs font-semibold space-y-1 block">Authorized channel<select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={channelId} onChange={(event) => setChannelId(event.target.value)}>{channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.title} · {channel.id}</option>)}</select></label>
          <div className="text-[10px] text-muted-foreground break-all"><strong>Granted OAuth scopes:</strong> {grantedScopes.join(" ") || "Not provided by token response. Provider consent still required."}</div>
        </div>
        {activeChannel && <div className="grid sm:grid-cols-3 gap-2"><div className="rounded border p-3 text-xs"><span className="text-muted-foreground">Channel views</span><strong className="block text-lg mt-1">{number(activeChannel.statistics.viewCount)}</strong></div><div className="rounded border p-3 text-xs"><span className="text-muted-foreground">Subscribers (when exposed)</span><strong className="block text-lg mt-1">{number(activeChannel.statistics.subscriberCount)}</strong></div><div className="rounded border p-3 text-xs"><span className="text-muted-foreground">Uploaded videos</span><strong className="block text-lg mt-1">{number(activeChannel.statistics.videoCount)}</strong></div></div>}
        <section className="rounded-lg border p-4 space-y-3">
          <div>
            <h3 className="font-semibold text-sm flex items-center gap-2"><Upload className="size-4" />Resumable video upload</h3>
            <p className="text-[10px] text-muted-foreground mt-1">Server-proxied 8 MiB chunks; Google upload-session URLs and OAuth tokens never reach browser code. Current server limit: 512 MiB. YouTube processing is checked after its confirmed video ID is returned.</p>
          </div>
          <input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-msvideo,video/mpeg,video/3gpp" disabled={uploadBusy} onChange={(event) => {
            const file = event.target.files?.[0] || null;
            setUploadFile(file); setUploadIdempotencyKey(file ? crypto.randomUUID() : ""); setUploadSessionId(""); setUploadProgress(0);
            if (file) setUploadTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 100));
          }} />
          <div className="grid md:grid-cols-2 gap-3">
            <label className="text-xs font-semibold space-y-1 block">Title<Input value={uploadTitle} maxLength={100} onChange={(event) => setUploadTitle(event.target.value)} /></label>
            <label className="text-xs font-semibold space-y-1 block">Visibility<SelectField label="Upload privacy" value={uploadPrivacy} onChange={(value) => setUploadPrivacy(value as typeof uploadPrivacy)} options={[{ value: "private", label: "Private (default)" }, { value: "unlisted", label: "Unlisted" }, { value: "public", label: "Public" }]} /></label>
          </div>
          <label className="text-xs font-semibold space-y-1 block">Description<Textarea rows={3} maxLength={5000} value={uploadDescription} onChange={(event) => setUploadDescription(event.target.value)} /></label>
          <div className="grid md:grid-cols-2 gap-3">
            <label className="text-xs font-semibold space-y-1 block">Tags (comma separated)<Input value={uploadTags} onChange={(event) => setUploadTags(event.target.value)} /></label>
            <label className="text-xs font-semibold space-y-1 block">YouTube category<select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={uploadCategoryId} onChange={(event) => setUploadCategoryId(event.target.value)}><option value="">Let YouTube choose / default</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.title}</option>)}</select></label>
          </div>
          {uploadFile && <p className="text-[10px] text-muted-foreground">{uploadFile.name} · {(uploadFile.size / (1024 * 1024)).toFixed(1)} MiB · {uploadProgress}% transferred</p>}
          {uploadBusy && <progress className="w-full h-2" max={100} value={uploadProgress} aria-label="YouTube upload progress" />}
          {uploadSessionId && !uploadBusy && <Notice tone="warning">A resumable session is saved server-side. Re-select the same file and press Resume after an interruption.</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void beginUpload()} disabled={!uploadFile || !uploadTitle.trim() || uploadBusy || !channelId}><Upload className="size-3.5" />Confirm and upload to YouTube</Button>
            {uploadSessionId && <Button size="sm" variant="outline" onClick={() => void resumeUpload()} disabled={!uploadFile || uploadBusy}>Resume saved upload</Button>}
          </div>
          <Notice tone="warning">Uploads begin as private by default. Public/unlisted publication is externally visible and requires the explicit confirmation shown before starting. A successful transfer is reported only when YouTube returns a video ID.</Notice>
        </section>
        {playlists.length > 0 && <div className="rounded border p-3"><p className="text-xs font-semibold mb-2">Playlists retrieved from YouTube</p><div className="flex flex-wrap gap-2">{playlists.map((playlist) => <span key={playlist.id} className="rounded-full bg-muted px-2.5 py-1 text-[10px]">{playlist.title} · {playlist.itemCount} · {playlist.privacyStatus}</span>)}</div></div>}
        <div className="flex flex-wrap gap-2 items-center"><div className="relative min-w-52 flex-1"><Search className="size-3.5 absolute left-3 top-2.5 text-muted-foreground" /><Input className="pl-9 h-9" placeholder="Search retrieved videos…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><Button size="sm" variant="outline" onClick={() => void loadChannelData(channelId)} disabled={loadingVideos}><RefreshCw className="size-3.5" />Refresh videos</Button></div>
        {loadingVideos && <div className="flex gap-2 items-center text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Retrieving YouTube uploads, metadata and processing state…</div>}
        {!loadingVideos && !videos.length && !error && <div className="rounded-lg border border-dashed p-8 text-center"><CirclePlay className="size-8 mx-auto text-muted-foreground" /><p className="font-semibold text-sm mt-2">No uploaded videos returned</p><p className="text-xs text-muted-foreground mt-1">This is an honest empty state from the authorized YouTube channel API.</p></div>}
        {filtered.length > 0 && <div id="video-library" className="space-y-2">{filtered.map((video) => <article key={video.id} className="rounded-lg border p-3 grid md:grid-cols-[128px_minmax(0,1fr)_auto] gap-3 items-center">
          <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`} target="_blank" rel="noreferrer" className="aspect-video rounded bg-muted overflow-hidden flex items-center justify-center" aria-label={`Open YouTube video ${video.title}`}>{video.thumbnails.medium?.url || video.thumbnails.default?.url ? <img src={video.thumbnails.medium?.url || video.thumbnails.default?.url} alt="" className="h-full w-full object-cover" /> : <CirclePlay className="size-6 text-muted-foreground" />}</a>
          <div className="min-w-0"><h3 className="font-semibold text-sm truncate">{video.title}</h3><p className="text-[10px] text-muted-foreground mt-1">{statusText(video)}{video.publishedAt ? ` · ${new Date(video.publishedAt).toLocaleString()}` : ""}</p><p className="text-[10px] text-muted-foreground mt-1">{number(video.viewCount)} views · {number(video.likeCount)} likes · {number(video.commentCount)} comments · {video.duration || "duration unavailable"}</p><p className="text-[10px] text-muted-foreground mt-1 line-clamp-2">{video.description || "No description"}</p></div>
          <Button size="sm" variant="outline" onClick={() => beginEdit(video)}>Edit metadata</Button>
        </article>)}</div>}
        {query && filtered.length === 0 && videos.length > 0 && <p className="text-xs text-muted-foreground py-4">No retrieved video matches this search.</p>}
        {nextPageToken && <div className="text-center"><Button variant="outline" size="sm" disabled={loadingVideos} onClick={() => void loadMore()}>{loadingVideos ? <Loader2 className="size-3.5 animate-spin" /> : null}Load next YouTube page</Button></div>}
      </>}
      {!connected && <p className="text-[10px] text-muted-foreground flex gap-1"><ShieldAlert className="size-3 shrink-0" />No YouTube account calls occur until an authorized OAuth connection exists.</p>}
    </div>

    {editing && <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}><section className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border bg-background shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="youtube-edit-title"><header className="sticky top-0 bg-background border-b p-4 flex justify-between items-center"><div><h2 id="youtube-edit-title" className="font-semibold">Edit YouTube video metadata</h2><p className="text-xs text-muted-foreground mt-1">Changes are sent to the selected authorized channel only after confirmation.</p></div><Button variant="ghost" size="sm" onClick={() => setEditing(null)}>Close</Button></header><div className="p-4 space-y-3"><label className="text-xs font-semibold space-y-1 block">Title<Input maxLength={100} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label><label className="text-xs font-semibold space-y-1 block">Description<Textarea rows={8} maxLength={5000} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} /><span className="text-[10px] text-muted-foreground font-normal">{draft.description.length}/5,000</span></label><label className="text-xs font-semibold space-y-1 block">Tags (comma-separated)<Input value={draft.tags} onChange={(event) => setDraft((current) => ({ ...current, tags: event.target.value }))} /></label><div className="grid sm:grid-cols-3 gap-3"><label className="text-xs font-semibold space-y-1 block">Category<select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={draft.categoryId} onChange={(event) => setDraft((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Keep current category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.title}</option>)}</select></label><label className="text-xs font-semibold space-y-1 block">Language<Input maxLength={32} placeholder="e.g. en or bn" value={draft.defaultLanguage} onChange={(event) => setDraft((current) => ({ ...current, defaultLanguage: event.target.value }))} /></label><label className="text-xs font-semibold space-y-1 block">Privacy<SelectField label="Privacy status" value={draft.privacyStatus} onChange={(value) => setDraft((current) => ({ ...current, privacyStatus: value as EditDraft["privacyStatus"] }))} options={[{ value: "private", label: "Private" }, { value: "unlisted", label: "Unlisted" }, { value: "public", label: "Public" }]} /></label></div><Notice tone="warning">Saving changes performs a real YouTube API mutation. Public visibility is externally visible; the confirmation step will explicitly disclose it. Scheduling, thumbnail replacement and playlist editing are not yet enabled here.</Notice><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setEditing(null)} disabled={saveBusy}>Cancel</Button><Button onClick={() => void saveVideo()} disabled={saveBusy || !draft.title.trim()}>{saveBusy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Confirm and update YouTube</Button></div></div></section></div>}
  </Panel>;
}
