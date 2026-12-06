"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ArrowUpRight, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/page-primitives";
import { UploadButton } from "@/components/admin/upload-button";
import { adminFetch, fmtDay } from "@/components/admin/lib";

/**
 * Family page editor — the page the owner maintains himself.
 *
 * Everything the public page at /family shows is edited here: the page
 * text and picture, the family members and the updates. Nothing is
 * seeded with family data.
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
type PostDraft = Omit<FamilyPost, "id" | "sortOrder" | "createdAt">;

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
  visible: true,
};

function PictureField({
  id,
  url,
  alt,
  onChange,
}: {
  id: string;
  url: string | null;
  alt: string;
  onChange: (next: { url: string | null; alt: string }) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Picture</Label>
      <div className="flex flex-wrap items-center gap-3">
        {url ? (
          <img
            src={url}
            alt=""
            className="h-20 w-20 rounded-lg border object-cover"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed text-[11px] text-muted-foreground">
            No picture
          </div>
        )}
        <div className="flex flex-col gap-2">
          <UploadButton
            category="family"
            label="Upload picture"
            onUploaded={(asset) => onChange({ url: asset.url, alt })}
          />
          {url && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onChange({ url: null, alt })}
            >
              Remove picture
            </Button>
          )}
        </div>
      </div>
      <Input
        id={id}
        value={url ?? ""}
        placeholder="Or paste a picture address that starts with / or https://"
        onChange={(e) => onChange({ url: e.target.value || null, alt })}
      />
      <Input
        value={alt}
        placeholder="Describe the picture for screen readers"
        onChange={(e) => onChange({ url, alt: e.target.value })}
      />
    </div>
  );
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
        await adminFetch(`/api/v1/admin/family/members/${editingMember}`, {
          method: "PATCH",
          body: JSON.stringify(memberDraft),
        });
        toast.success("Family member saved.");
      } else {
        await adminFetch("/api/v1/admin/family/members", {
          method: "POST",
          body: JSON.stringify(memberDraft),
        });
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
        await adminFetch(`/api/v1/admin/family/posts/${editingPost}`, {
          method: "PATCH",
          body: JSON.stringify(postDraft),
        });
        toast.success("Update saved.");
      } else {
        await adminFetch("/api/v1/admin/family/posts", {
          method: "POST",
          body: JSON.stringify(postDraft),
        });
        toast.success("Update added.");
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

  async function removePost(post: FamilyPost) {
    if (!confirm(`Remove the update "${post.title}"?`)) return;
    try {
      await adminFetch(`/api/v1/admin/family/posts/${post.id}`, { method: "DELETE" });
      toast.success("Update removed.");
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

  return (
    <div className="space-y-8 p-6">
      <PageHeader
        title="Family"
        subtitle="The public page at /family. Only the owner and the super admin can change it."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/family" target="_blank">
              View page <ArrowUpRight className="ml-1 h-3 w-3" />
            </Link>
          </Button>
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
        <PictureField
          id="family-hero"
          url={page.heroImage}
          alt={page.heroAlt ?? ""}
          onChange={({ url, alt }) => setPage({ ...page, heroImage: url, heroAlt: alt })}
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
            <PictureField
              id="member-photo"
              url={memberDraft.photoUrl}
              alt={memberDraft.photoAlt ?? ""}
              onChange={({ url, alt }) => setMemberDraft({ ...memberDraft, photoUrl: url, photoAlt: alt })}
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

      {/* ─── Updates ─────────────────────────────────────────────── */}
      <section className="space-y-4 rounded-xl border p-5">
        <h2 className="type-section">Updates</h2>
        {page.posts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No updates yet. Write the first one below.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {page.posts.map((post) => (
              <li key={post.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {post.title}{" "}
                    {!post.visible && <Badge variant="outline" className="ml-1 text-[10px]">Hidden</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">{fmtDay(post.createdAt)}</p>
                </div>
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
          <PictureField
            id="post-image"
            url={postDraft.imageUrl}
            alt={postDraft.imageAlt ?? ""}
            onChange={({ url, alt }) => setPostDraft({ ...postDraft, imageUrl: url, imageAlt: alt })}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="post-visible"
                checked={postDraft.visible}
                onCheckedChange={(checked) => setPostDraft({ ...postDraft, visible: checked })}
              />
              <Label htmlFor="post-visible">Show on the page</Label>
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
                {editingPost ? "Save update" : "Add update"}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
