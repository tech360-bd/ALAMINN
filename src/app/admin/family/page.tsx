"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowUpRight, Check, Loader2, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/page-primitives";
import { ImageField } from "@/components/admin/image-field";
import { GalleryField } from "@/components/admin/gallery-field";
import { adminFetch, fmtDay } from "@/components/admin/lib";

/**
 * Family page editor — the page the owner maintains himself.
 *
 * Everything the public page at /family shows is edited here: the page
 * text and picture, the family members and the family stories. A family
 * story becomes public only when it is Published, set to Public and
 * approved by the owner; approval is its own button and is recorded.
 */

type FamilyMember = {
  id: string;
  name: string;
  relation: string;
  note: string;
  photoUrl: string | null;
  photoAlt: string | null;
  sortOrder: number;
  visible: boolean;
};

type FamilyPost = {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  imageAlt: string | null;
  imageFocus: string | null;
  imageCaption: string | null;
  category: string;
  tags: string | null;
  gallery: string | null;
  status: string;
  visibility: string;
  ownerApproved: boolean;
  approvedAt: string | null;
  approvedBy: string | null;
  sortOrder: number;
  visible: boolean;
  createdAt: string;
};

type FamilyPage = {
  id: string;
  title: string;
  subtitle: string;
  intro: string;
  heroImage: string | null;
  heroAlt: string | null;
  visibility: string;
  noIndex: boolean;
  members: FamilyMember[];
  posts: FamilyPost[];
};

type MemberDraft = Omit<FamilyMember, "id" | "sortOrder">;
type PostDraft = Omit<
  FamilyPost,
  "id" | "sortOrder" | "createdAt" | "ownerApproved" | "approvedAt" | "approvedBy" | "gallery"
> & { gallery: string };

const EMPTY_MEMBER: MemberDraft = {
  name: "",
  relation: "",
  note: "",
  photoUrl: null,
  photoAlt: "",
  visible: true,
};

const EMPTY_POST: PostDraft = {
  title: "",
  body: "",
  imageUrl: null,
  imageAlt: "",
  imageFocus: "",
  imageCaption: "",
  category: "",
  tags: "",
  gallery: "[]",
  status: "draft",
  visibility: "private",
  visible: true,
};

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
];

const VISIBILITY_OPTIONS = [
  { value: "private", label: "Private — only the admin console" },
  { value: "unlisted", label: "Unlisted — reachable by its address, never listed" },
  { value: "public", label: "Public — listed on the family page and in the Journal" },
];

function warningsOf(meta: Record<string, unknown> | undefined): string[] {
  return Array.isArray(meta?.warnings) ? (meta?.warnings as string[]) : [];
}

export default function AdminFamilyPage() {
  const [page, setPage] = useState<FamilyPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingPage, setSavingPage] = useState(false);

  const [memberDraft, setMemberDraft] = useState<MemberDraft>(EMPTY_MEMBER);
  const [editingMember, setEditingMember] = useState<string | null>(null);
  const [postDraft, setPostDraft] = useState<PostDraft>(EMPTY_POST);
  const [editingPost, setEditingPost] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await adminFetch<FamilyPage>("/api/v1/admin/family");
      setPage(result.data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The family page could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await adminFetch<FamilyPage>("/api/v1/admin/family");
        if (cancelled) return;
        setPage(result.data);
        setError(null);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "The family page could not be loaded.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const message = (e: unknown) => (e instanceof Error ? e.message : "The change was not saved.");

  async function savePage() {
    if (!page) return;
    setSavingPage(true);
    try {
      const result = await adminFetch<FamilyPage>("/api/v1/admin/family", {
        method: "PUT",
        body: JSON.stringify({
          title: page.title,
          subtitle: page.subtitle,
          intro: page.intro,
          heroImage: page.heroImage,
          heroAlt: page.heroAlt,
          visibility: page.visibility,
          noIndex: page.noIndex,
        }),
      });
      setPage((current) => (current ? { ...current, ...result.data } : current));
      warningsOf(result.meta).forEach((warning) => toast.warning(warning));
      toast.success("Family page saved.");
    } catch (e) {
      toast.error(message(e));
    } finally {
      setSavingPage(false);
    }
  }

  async function saveMember() {
    setBusy(true);
    try {
      if (editingMember) {
        const result = await adminFetch(`/api/v1/admin/family/members/${editingMember}`, {
          method: "PATCH",
          body: JSON.stringify(memberDraft),
        });
        warningsOf(result.meta).forEach((warning) => toast.warning(warning));
        toast.success("Family member saved.");
      } else {
        const result = await adminFetch("/api/v1/admin/family/members", {
          method: "POST",
          body: JSON.stringify(memberDraft),
        });
        warningsOf(result.meta).forEach((warning) => toast.warning(warning));
        toast.success("Family member added.");
      }
      setMemberDraft(EMPTY_MEMBER);
      setEditingMember(null);
      await load();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(member: FamilyMember) {
    if (!confirm(`Remove "${member.name}" from the family page?`)) return;
    try {
      await adminFetch(`/api/v1/admin/family/members/${member.id}`, { method: "DELETE" });
      toast.success("Family member removed.");
      await load();
    } catch (e) {
      toast.error(message(e));
    }
  }

  async function savePost() {
    setBusy(true);
    try {
      if (editingPost) {
        const result = await adminFetch(`/api/v1/admin/family/posts/${editingPost}`, {
          method: "PATCH",
          body: JSON.stringify(postDraft),
        });
        warningsOf(result.meta).forEach((warning) => toast.warning(warning));
        toast.success("Family story saved.");
      } else {
        const result = await adminFetch("/api/v1/admin/family/posts", {
          method: "POST",
          body: JSON.stringify(postDraft),
        });
        warningsOf(result.meta).forEach((warning) => toast.warning(warning));
        toast.success("Family story added. It stays private until you approve it.");
      }
      setPostDraft(EMPTY_POST);
      setEditingPost(null);
      await load();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function setApproval(post: FamilyPost, approved: boolean) {
    setBusy(true);
    try {
      const result = await adminFetch(`/api/v1/admin/family/posts/${post.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ approved }),
      });
      warningsOf(result.meta).forEach((warning) => toast.warning(warning));
      toast.success(approved ? "Family story approved." : "Approval withdrawn.");
      await load();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function removePost(post: FamilyPost) {
    if (!confirm(`Remove the family story "${post.title}"?`)) return;
    try {
      await adminFetch(`/api/v1/admin/family/posts/${post.id}`, { method: "DELETE" });
      toast.success("Family story removed.");
      await load();
    } catch (e) {
      toast.error(message(e));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the family page…
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="p-6">
        <PageHeader title="Family" subtitle="This page is private to the owner and the super admin." />
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error ?? "The family page could not be loaded."}
        </p>
      </div>
    );
  }

  const pageUploadVisibility = page.visibility === "hidden" ? "private" : "public";

  return (
    <div className="space-y-8 p-6">
      <PageHeader
        title="Family"
        subtitle="The public page at /family and the Family Stories of the Journal. Only the owner and the super admin can change it."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/family" target="_blank">
                View page <ArrowUpRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/journal/family" target="_blank">
                Family Stories <ArrowUpRight className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
        }
      />

      {/* ─── Page text and settings ─────────────────────────────── */}
      <section className="space-y-4 rounded-xl border p-5">
        <h2 className="type-section">Page</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="family-title">Title</Label>
            <Input
              id="family-title"
              value={page.title}
              maxLength={120}
              onChange={(e) => setPage({ ...page, title: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="family-subtitle">Subtitle</Label>
            <Input
              id="family-subtitle"
              value={page.subtitle}
              maxLength={300}
              onChange={(e) => setPage({ ...page, subtitle: e.target.value })}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="family-intro">Introduction</Label>
          <Textarea
            id="family-intro"
            rows={4}
            value={page.intro}
            maxLength={4000}
            onChange={(e) => setPage({ ...page, intro: e.target.value })}
          />
        </div>
        <ImageField
          id="family-hero"
          label="Page picture"
          category="family"
          uploadVisibility={pageUploadVisibility}
          showRatio={false}
          showFocus={false}
          showCaption={false}
          value={{ url: page.heroImage ?? "", alt: page.heroAlt ?? "", focus: "", caption: "", ratio: "" }}
          onChange={(next) => setPage({ ...page, heroImage: next.url || null, heroAlt: next.alt })}
        />
        <div className="flex flex-wrap items-center gap-6 pt-2">
          <div className="flex items-center gap-2">
            <Switch
              id="family-public"
              checked={page.visibility !== "hidden"}
              onCheckedChange={(checked) =>
                setPage({ ...page, visibility: checked ? "public" : "hidden" })
              }
            />
            <Label htmlFor="family-public">Show on the public site</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="family-noindex"
              checked={page.noIndex}
              onCheckedChange={(checked) => setPage({ ...page, noIndex: checked })}
            />
            <Label htmlFor="family-noindex">Keep out of search engines</Label>
          </div>
          <Button onClick={savePage} disabled={savingPage}>
            {savingPage && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Save page
          </Button>
        </div>
      </section>

      {/* ─── Family members ─────────────────────────────────────── */}
      <section className="space-y-4 rounded-xl border p-5">
        <h2 className="type-section">Family members</h2>
        {page.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">No members yet. Add the first one below.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {page.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-3 p-3">
                {member.photoUrl ? (
                  <img src={member.photoUrl} alt="" className="h-12 w-12 rounded-full border object-cover" />
                ) : (
                  <div className="h-12 w-12 rounded-full border border-dashed" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {member.name}{" "}
                    {!member.visible && <Badge variant="outline" className="ml-1 text-[10px]">Hidden</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">{member.relation}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingMember(member.id);
                    setMemberDraft({
                      name: member.name,
                      relation: member.relation,
                      note: member.note,
                      photoUrl: member.photoUrl,
                      photoAlt: member.photoAlt ?? "",
                      visible: member.visible,
                    });
                  }}
                >
                  <Pencil className="mr-1 h-3 w-3" /> Edit
                </Button>
                <Button size="sm" variant="outline" onClick={() => removeMember(member)}>
                  <Trash2 className="mr-1 h-3 w-3" /> Remove
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-4 rounded-lg border border-dashed p-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="member-name">Name</Label>
            <Input
              id="member-name"
              value={memberDraft.name}
              maxLength={120}
              onChange={(e) => setMemberDraft({ ...memberDraft, name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="member-relation">Relation</Label>
            <Input
              id="member-relation"
              value={memberDraft.relation}
              maxLength={120}
              placeholder="e.g. Wife, Son, Mother"
              onChange={(e) => setMemberDraft({ ...memberDraft, relation: e.target.value })}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="member-note">Short note</Label>
            <Textarea
              id="member-note"
              rows={3}
              value={memberDraft.note}
              maxLength={2000}
              onChange={(e) => setMemberDraft({ ...memberDraft, note: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <ImageField
              id="member-photo"
              label="Picture"
              category="family"
              uploadVisibility={pageUploadVisibility}
              showRatio={false}
              showFocus={false}
              showCaption={false}
              value={{ url: memberDraft.photoUrl ?? "", alt: memberDraft.photoAlt ?? "", focus: "", caption: "", ratio: "" }}
              onChange={(next) => setMemberDraft({ ...memberDraft, photoUrl: next.url || null, photoAlt: next.alt })}
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="member-visible"
              checked={memberDraft.visible}
              onCheckedChange={(checked) => setMemberDraft({ ...memberDraft, visible: checked })}
            />
            <Label htmlFor="member-visible">Show on the page</Label>
          </div>
          <div className="flex justify-end gap-2">
            {editingMember && (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingMember(null);
                  setMemberDraft(EMPTY_MEMBER);
                }}
              >
                Cancel
              </Button>
            )}
            <Button onClick={saveMember} disabled={busy || !memberDraft.name.trim()}>
              {editingMember ? <Pencil className="mr-1 h-4 w-4" /> : <Plus className="mr-1 h-4 w-4" />}
              {editingMember ? "Save member" : "Add member"}
            </Button>
          </div>
        </div>
      </section>

      {/* ─── Family stories ─────────────────────────────────────── */}
      <section className="space-y-4 rounded-xl border p-5">
        <div>
          <h2 className="type-section">Family stories</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            A story is shown to visitors only when it is Published, set to Public and approved by you. Saving a story
            never publishes it, and its pictures stay private until then.
          </p>
        </div>
        {page.posts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No family stories yet. Write the first one below.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {page.posts.map((post) => (
              <li key={post.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{post.title}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    <Badge variant={post.status === "published" ? "default" : "secondary"}>{post.status}</Badge>
                    <Badge variant={post.visibility === "public" ? "default" : "outline"}>{post.visibility}</Badge>
                    {post.ownerApproved ? (
                      <Badge variant="outline" className="gap-1">
                        <ShieldCheck className="h-3 w-3" /> Approved
                      </Badge>
                    ) : (
                      <Badge variant="outline">Not approved</Badge>
                    )}
                    {!post.visible && <Badge variant="outline">Hidden</Badge>}
                    <span>{fmtDay(post.createdAt)}</span>
                  </p>
                </div>
                {post.ownerApproved ? (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void setApproval(post, false)}>
                    Withdraw approval
                  </Button>
                ) : (
                  <Button size="sm" disabled={busy} onClick={() => void setApproval(post, true)}>
                    <Check className="mr-1 h-3 w-3" /> Approve
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingPost(post.id);
                    setPostDraft({
                      title: post.title,
                      body: post.body,
                      imageUrl: post.imageUrl,
                      imageAlt: post.imageAlt ?? "",
                      imageFocus: post.imageFocus ?? "",
                      imageCaption: post.imageCaption ?? "",
                      category: post.category ?? "",
                      tags: post.tags ?? "",
                      gallery: post.gallery ?? "[]",
                      status: post.status,
                      visibility: post.visibility,
                      visible: post.visible,
                    });
                  }}
                >
                  <Pencil className="mr-1 h-3 w-3" /> Edit
                </Button>
                <Button size="sm" variant="outline" onClick={() => removePost(post)}>
                  <Trash2 className="mr-1 h-3 w-3" /> Remove
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-4 rounded-lg border border-dashed p-4">
          <div className="space-y-2">
            <Label htmlFor="post-title">Title</Label>
            <Input
              id="post-title"
              value={postDraft.title}
              maxLength={120}
              onChange={(e) => setPostDraft({ ...postDraft, title: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="post-body">Text</Label>
            <Textarea
              id="post-body"
              rows={6}
              value={postDraft.body}
              maxLength={8000}
              onChange={(e) => setPostDraft({ ...postDraft, body: e.target.value })}
            />
          </div>
          <ImageField
            id="post-image"
            label="Cover picture"
            category="family"
            uploadVisibility="private"
            showRatio={false}
            help="Pictures are uploaded privately. They become public only when the story is published, public and approved."
            value={{
              url: postDraft.imageUrl ?? "",
              alt: postDraft.imageAlt ?? "",
              focus: postDraft.imageFocus ?? "",
              caption: postDraft.imageCaption ?? "",
              ratio: "",
            }}
            onChange={(next) =>
              setPostDraft({
                ...postDraft,
                imageUrl: next.url || null,
                imageAlt: next.alt,
                imageFocus: next.focus,
                imageCaption: next.caption,
              })
            }
          />
          <GalleryField
            id="post-gallery"
            label="Gallery"
            category="family"
            uploadVisibility="private"
            value={postDraft.gallery}
            onChange={(gallery) => setPostDraft({ ...postDraft, gallery })}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="post-category">Category</Label>
              <Input
                id="post-category"
                value={postDraft.category}
                maxLength={120}
                onChange={(e) => setPostDraft({ ...postDraft, category: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="post-tags">Tags (comma separated)</Label>
              <Input
                id="post-tags"
                value={postDraft.tags ?? ""}
                maxLength={500}
                onChange={(e) => setPostDraft({ ...postDraft, tags: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="post-status">Status</Label>
              <Select value={postDraft.status} onValueChange={(status) => setPostDraft({ ...postDraft, status })}>
                <SelectTrigger id="post-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="post-visibility">Visibility</Label>
              <Select value={postDraft.visibility} onValueChange={(visibility) => setPostDraft({ ...postDraft, visibility })}>
                <SelectTrigger id="post-visibility"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {VISIBILITY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="post-visible"
                checked={postDraft.visible}
                onCheckedChange={(checked) => setPostDraft({ ...postDraft, visible: checked })}
              />
              <Label htmlFor="post-visible">Show in the family page and the Journal list</Label>
            </div>
            <div className="flex gap-2">
              {editingPost && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditingPost(null);
                    setPostDraft(EMPTY_POST);
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button onClick={savePost} disabled={busy || !postDraft.title.trim()}>
                {editingPost ? <Pencil className="mr-1 h-4 w-4" /> : <Plus className="mr-1 h-4 w-4" />}
                {editingPost ? "Save story" : "Add story"}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
