"use client";

import { Suspense, useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CrudList, type Column } from "@/components/admin/crud-list";
import { ResourceDialog, type Field } from "@/components/admin/resource-dialog";
import { PageHeader, ErrorState } from "@/components/admin/page-primitives";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { JournalCover } from "@/components/site/journal-cover";
import { JournalEmbed } from "@/components/site/journal-embed";
import { KIND_LABEL, parseGallery, parseTags, type ArticleKind } from "@/lib/journal/visibility";
import { ArrowUpRight, Archive, Globe, Loader2, Pencil, Share2, Trash2 } from "lucide-react";
import { toast } from "sonner";

/**
 * Journal Studio — the one editor for everything stored as an Article:
 * professional Articles, Life Moments, Travel Stories, Social Stories and
 * Research notes.
 *
 * Nothing is published by saving. A new record starts as a draft that is
 * private; publishing is a separate, explicit action, and the visibility
 * (Public / Unlisted / Private) is set by the owner.
 */

type Story = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  body: string;
  category: string;
  tags: string | null;
  author: string;
  readingMinutes: number;
  status: string;
  visibility: string;
  journalSection: string;
  featured: boolean;
  publishedAt: string;
  sourceUrl: string | null;
  embedUrl: string | null;
  coverMedia: string | null;
  coverAlt: string | null;
  coverFocus: string | null;
  coverCaption: string | null;
  coverRatio: string | null;
  gallery: string | null;
};

type SocialPost = {
  id: string;
  title: string;
  body: string;
  mediaUrls: string | null;
  status: string;
  createdAt: string;
};

const KIND_TABS: { value: "all" | ArticleKind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "article", label: "Articles" },
  { value: "life", label: "Life Moments" },
  { value: "travel", label: "Travel Stories" },
  { value: "social", label: "Social Stories" },
  { value: "research", label: "Research" },
];

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "review", label: "Review" },
  { value: "approved", label: "Approved" },
  { value: "scheduled", label: "Scheduled" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
];

const VISIBILITY_OPTIONS = [
  { value: "private", label: "Private — only the admin console" },
  { value: "unlisted", label: "Unlisted — reachable by its address, never listed" },
  { value: "public", label: "Public — listed everywhere" },
];

const KIND_OPTIONS = [
  { value: "article", label: "Article" },
  { value: "life", label: "Life Moment" },
  { value: "travel", label: "Travel Story" },
  { value: "social", label: "Social Story" },
  { value: "research", label: "Research" },
];

const FIELDS: Field[] = [
  { name: "kind", label: "Kind", type: "select", options: KIND_OPTIONS, required: true },
  { name: "title", label: "Title", type: "text", required: true },
  { name: "slug", label: "Slug", type: "text", required: true, placeholder: "made from the title when left empty" },
  {
    name: "summary",
    label: "Summary",
    type: "textarea",
    rows: 3,
    help: "Required for an Article. Shown under the title and in listings.",
  },
  { name: "body", label: "Body", type: "textarea", rows: 12, help: "Required for an Article. Blank lines separate paragraphs." },
  {
    name: "category",
    label: "Category",
    type: "text",
    help: "For an Article: executive-leadership, business-operations, sales-growth, international-education, university-partnerships, bangladesh-market, ai-automation, crm-technology, digital-marketing, personal-branding or professional-development.",
  },
  { name: "tags", label: "Tags (comma separated)", type: "text" },
  { name: "author", label: "Author", type: "text" },
  { name: "readingMinutes", label: "Reading time (minutes)", type: "number" },
  {
    name: "coverMedia",
    label: "Cover picture",
    type: "image",
    altKey: "coverAlt",
    focusKey: "coverFocus",
    captionKey: "coverCaption",
    ratioKey: "coverRatio",
    category: "journal",
    help: "Uploaded pictures follow the visibility chosen below until the story is saved.",
  },
  { name: "gallery", label: "Gallery", type: "gallery", category: "journal" },
  {
    name: "sourceUrl",
    label: "Source address",
    type: "url",
    placeholder: "https://…",
    help: "The original post a Social Story was curated from. It is stored as a link only: nothing is fetched and nothing is synchronized.",
  },
  {
    name: "embedUrl",
    label: "Official embed address",
    type: "url",
    placeholder: "https://www.youtube.com/watch?v=…",
    help: "Optional. Only official players (YouTube, Vimeo, Facebook, Instagram, LinkedIn, X) are rendered.",
  },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: STATUS_OPTIONS,
    help: "Only “Published” can be seen outside the admin console.",
  },
  { name: "visibility", label: "Visibility", type: "select", options: VISIBILITY_OPTIONS },
  { name: "featured", label: "Featured", type: "checkbox" },
];

function kindOfStory(story: Story): ArticleKind {
  return story.journalSection ? (story.journalSection as ArticleKind) : "article";
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

/** The story as the public page shows it, from the values being edited. */
function StoryPreview({ values }: { values: Record<string, unknown> }) {
  const title = asString(values.title);
  const cover = asString(values.coverMedia);
  const body = asString(values.body);
  const gallery = parseGallery(asString(values.gallery));
  const tags = parseTags(asString(values.tags));
  return (
    <article className="mx-auto max-w-2xl">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="secondary">{KIND_LABEL[(asString(values.kind) || "article") as ArticleKind] ?? "Article"}</Badge>
        {asString(values.category) && <Badge variant="outline">{asString(values.category)}</Badge>}
        {asString(values.status) !== "published" && <Badge variant="outline">Not published</Badge>}
        {asString(values.visibility) !== "public" && (
          <Badge variant="outline">{asString(values.visibility) || "private"}</Badge>
        )}
      </div>
      <h2 className="mb-3 text-3xl font-bold tracking-tight">{title || "Untitled"}</h2>
      {asString(values.summary) && (
        <p className="mb-4 text-lg leading-relaxed text-muted-foreground">{asString(values.summary)}</p>
      )}
      {cover ? (
        <JournalCover
          cover={{
            url: cover,
            alt: asString(values.coverAlt) || title,
            focus: asString(values.coverFocus) || null,
            caption: asString(values.coverCaption) || null,
            ratio: asString(values.coverRatio) || "16:10",
          }}
          className="mb-6"
        />
      ) : null}
      <div className="space-y-3">
        {body
          .split(/\n{2,}/)
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part, index) => (
            <p key={index} className="whitespace-pre-wrap leading-relaxed">
              {part}
            </p>
          ))}
      </div>
      <JournalEmbed url={asString(values.embedUrl) || null} title={title} />
      {gallery.length > 0 && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {gallery.map((item, index) => (
            <JournalCover
              key={`${item.url}-${index}`}
              cover={{ url: item.url, alt: item.alt, focus: item.focus, ratio: "4:3" }}
              showCaption={false}
            />
          ))}
        </div>
      )}
      {asString(values.sourceUrl) && (
        <p className="mt-6 text-sm text-muted-foreground">
          Originally shared on{" "}
          <a href={asString(values.sourceUrl)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
            {asString(values.sourceUrl)}
          </a>
        </p>
      )}
      {tags.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          {tags.map((tag) => (
            <Badge key={tag} variant="outline">{tag}</Badge>
          ))}
        </div>
      )}
    </article>
  );
}

function JournalStudio() {
  const searchParams = useSearchParams();
  const initialKind = searchParams.get("type");
  const [kind, setKind] = useState<string>(
    KIND_TABS.some((tab) => tab.value === initialKind) ? (initialKind as string) : "all",
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Story | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [socialOpen, setSocialOpen] = useState(false);
  const [socialPosts, setSocialPosts] = useState<SocialPost[]>([]);
  const [socialLoading, setSocialLoading] = useState(false);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceNotes, setSourceNotes] = useState("");
  const [sourceBusy, setSourceBusy] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  async function createSourceDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSourceBusy(true);
    setSourceError(null);
    try {
      const result = await adminFetch<{ article: Story; sourceMode: string }>("/api/v1/admin/journal/source-draft", {
        method: "POST",
        body: JSON.stringify({ sourceUrl, sourceNotes: sourceNotes.trim() || undefined, ownerConfirmed: true }),
      });
      setSourceOpen(false);
      setSourceUrl("");
      setSourceNotes("");
      setRefreshKey((key) => key + 1);
      toast.success(`Private draft created: ${result.data.article.title}. Review attribution and claims before any separate publication.`);
      startEdit(result.data.article);
    } catch (error) {
      setSourceError(error instanceof Error ? error.message : "Source draft could not be created.");
    } finally {
      setSourceBusy(false);
    }
  }

  const openSocialPicker = useCallback(async () => {
    setSocialOpen(true);
    setSocialLoading(true);
    setSocialError(null);
    try {
      const env = await adminFetch<{ items: SocialPost[] }>("/api/v1/admin/journal/social-sources");
      setSocialPosts(env.data.items);
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : "The social posts could not be loaded.");
    } finally {
      setSocialLoading(false);
    }
  }, []);

  function startNew() {
    setEditing(null);
    setDraft({
      kind: kind === "all" ? "article" : kind,
      status: "draft",
      visibility: "private",
      author: "Al Aminn",
      readingMinutes: 5,
      gallery: "[]",
      coverRatio: "16:10",
    });
    setDialogOpen(true);
  }

  function startFromSocial(post: SocialPost) {
    let media: string[] = [];
    try {
      const parsed: unknown = JSON.parse(post.mediaUrls ?? "[]");
      if (Array.isArray(parsed)) media = parsed.filter((url): url is string => typeof url === "string");
    } catch {
      media = [];
    }
    setSocialOpen(false);
    setEditing(null);
    // A draft only: the owner still adds the source address, checks the
    // pictures and publishes explicitly.
    setDraft({
      kind: "social",
      title: post.title,
      summary: post.body.slice(0, 400),
      body: post.body,
      coverMedia: media[0] ?? "",
      gallery: JSON.stringify(media.slice(1).map((url) => ({ url, alt: "", focus: null }))),
      status: "draft",
      visibility: "private",
      author: "Al Aminn",
      readingMinutes: 3,
      coverRatio: "16:10",
    });
    setDialogOpen(true);
  }

  function startEdit(story: Story) {
    setDraft(null);
    setEditing(story);
    setDialogOpen(true);
  }

  async function changeStatus(story: Story, status: string) {
    try {
      const env = await adminFetch(`/api/v1/admin/articles/${story.id}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      toast.success(status === "published" ? "Published." : status === "archived" ? "Archived." : "Unpublished.");
      // The status never changes the visibility: say so when nothing is live.
      if (status === "published" && story.visibility === "private") {
        toast.warning("Still private: set its visibility to Public or Unlisted for visitors to see it.");
      }
      const warnings = Array.isArray(env.meta?.warnings) ? (env.meta.warnings as string[]) : [];
      warnings.forEach((warning) => toast.warning(warning));
      setRefreshKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The change was not saved.");
    }
  }

  async function destroy(story: Story) {
    if (!confirm(`Delete “${story.title}”? This cannot be undone.`)) return;
    try {
      await adminFetch(`/api/v1/admin/articles/${story.id}`, { method: "DELETE" });
      toast.success("Deleted.");
      setRefreshKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed.");
    }
  }

  const columns: Column<Story>[] = [
    {
      key: "title",
      label: "Title",
      render: (story) => (
        <div>
          <div className="font-medium">{story.title}</div>
          <div className="font-mono text-xs text-muted-foreground">{story.slug}</div>
        </div>
      ),
    },
    {
      key: "kind",
      label: "Kind",
      render: (story) => <Badge variant="outline">{KIND_LABEL[kindOfStory(story)]}</Badge>,
    },
    {
      key: "status",
      label: "Status",
      render: (story) => (
        <Badge variant={story.status === "published" ? "default" : "secondary"}>{story.status}</Badge>
      ),
    },
    {
      key: "visibility",
      label: "Visibility",
      render: (story) => (
        <Badge variant={story.visibility === "public" ? "default" : "outline"}>{story.visibility}</Badge>
      ),
    },
    {
      key: "publishedAt",
      label: "Date",
      render: (story) => <span className="text-xs text-muted-foreground">{fmtDate(story.publishedAt)}</span>,
    },
  ];

  const initial: Record<string, unknown> = editing
    ? { ...editing, kind: kindOfStory(editing), gallery: editing.gallery ?? "[]", coverRatio: editing.coverRatio ?? "16:10" }
    : draft ?? {};

  return (
    <>
      <PageHeader
        title="Journal Studio"
        subtitle="Articles, Life Moments, Travel Stories, Social Stories and Research. Saving never publishes: choose Published and a visibility when you are ready."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => { setSourceError(null); setSourceOpen(true); }}>
              <Globe className="mr-1 h-4 w-4" /> Draft from source
            </Button>
            <Button variant="outline" size="sm" onClick={() => void openSocialPicker()}>
              <Share2 className="mr-1 h-4 w-4" /> Curate a social post
            </Button>
            <Button size="sm" onClick={startNew}>
              New story
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/journal" target="_blank">
                View journal <ArrowUpRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {KIND_TABS.map((tab) => (
          <Button
            key={tab.value}
            size="sm"
            variant={kind === tab.value ? "default" : "outline"}
            onClick={() => setKind(tab.value)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <CrudList<Story>
        key={`${kind}-${refreshKey}`}
        title="Stories"
        subtitle="Every record, whatever its status or visibility"
        endpoint={`/api/v1/admin/articles${kind === "all" ? "" : `?kind=${kind}`}`}
        columns={columns}
        filters={[
          { label: "Draft", value: "draft", param: "status" },
          { label: "Review", value: "review", param: "status" },
          { label: "Published", value: "published", param: "status" },
          { label: "Archived", value: "archived", param: "status" },
        ]}
        emptyMessage="No stories yet."
        rowActions={(story) => (
          <div className="flex justify-end gap-1">
            {story.status === "published" ? (
              <Button size="sm" variant="outline" onClick={() => void changeStatus(story, "draft")}>
                Unpublish
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => void changeStatus(story, "published")}>
                <Globe className="mr-1 h-3 w-3" /> Publish
              </Button>
            )}
            {story.status !== "archived" && (
              <Button size="sm" variant="ghost" title="Archive" onClick={() => void changeStatus(story, "archived")}>
                <Archive className="h-4 w-4" />
              </Button>
            )}
            <Button size="icon" variant="ghost" aria-label={`Edit ${story.title}`} onClick={() => startEdit(story)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" aria-label={`Delete ${story.title}`} onClick={() => void destroy(story)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      />

      {dialogOpen && (
        <ResourceDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onSaved={({ warnings }) => {
            setDialogOpen(false);
            setRefreshKey((k) => k + 1);
            toast.success(editing ? "Saved." : "Draft created. It is private until you publish it.");
            warnings.forEach((warning) => toast.warning(warning));
          }}
          endpoint="/api/v1/admin/articles"
          title={editing ? "Edit story" : "New story"}
          description="Saving keeps the status and visibility you chose. A story is visible to visitors only when its status is Published and its visibility is Public or Unlisted."
          fields={FIELDS}
          initial={initial}
          id={editing?.id}
          renderPreview={(values) => <StoryPreview values={values} />}
          transform={(payload) => {
            const next = { ...payload };
            const selected = asString(next.kind) || "article";
            next.journalSection = selected === "article" ? "" : selected;
            delete next.kind;
            return next;
          }}
        />
      )}

      <Dialog open={sourceOpen} onOpenChange={(open) => !open && !sourceBusy && setSourceOpen(false)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Draft from an attributed source</DialogTitle>
            <DialogDescription>Creates a private Blog draft only. Public article pages are fetched only when the host allows this crawler in robots.txt; fetched material is treated as untrusted and the source URL is retained for attribution.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createSourceDraft} className="space-y-4">
            <label className="block space-y-1 text-sm font-medium">Article or YouTube URL
              <input type="url" required maxLength={500} value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://example.com/article or https://youtu.be/..." className="w-full rounded-md border bg-background px-3 py-2 text-sm font-normal" />
            </label>
            <label className="block space-y-1 text-sm font-medium">Source notes / authorized transcript <span className="font-normal text-muted-foreground">(required for YouTube; metadata alone is not a transcript)</span>
              <textarea maxLength={24000} rows={6} value={sourceNotes} onChange={(event) => setSourceNotes(event.target.value)} placeholder="For YouTube, provide at least 120 characters of your notes or an authorized transcript. ALAMINN does not claim to watch the video." className="w-full rounded-md border bg-background px-3 py-2 text-sm font-normal" />
            </label>
            {sourceError && <ErrorState message={sourceError} />}
            <p className="text-xs text-muted-foreground">AI-generated prose is a starting point, not verified reporting. Review claims, wording, rights, attribution, and privacy. The created record is always Draft + Private; this action never publishes or schedules it.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={sourceBusy} onClick={() => setSourceOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={sourceBusy}>{sourceBusy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating private draft…</> : "Create private draft"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={socialOpen} onOpenChange={(open) => !open && setSocialOpen(false)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Curate a social post</DialogTitle>
            <DialogDescription>
              Pick one of your own social posts to start a Social Story. It becomes a private draft; you add the source
              address, check the pictures and publish when you are ready.
            </DialogDescription>
          </DialogHeader>
          {socialLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </p>
          )}
          {socialError && <ErrorState message={socialError} />}
          {!socialLoading && !socialError && socialPosts.length === 0 && (
            <p className="text-sm text-muted-foreground">No social posts are saved in the admin console yet.</p>
          )}
          <ul className="divide-y">
            {socialPosts.map((post) => (
              <li key={post.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{post.title}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{post.body}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {post.status} · {fmtDate(post.createdAt)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => startFromSocial(post)}>
                  Use this post
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function AdminJournalPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading the Journal Studio…</p>}>
      <JournalStudio />
    </Suspense>
  );
}
