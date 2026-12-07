"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, Archive, Globe, Pencil, Trash2 } from "lucide-react";
import { CrudList, type Column } from "@/components/admin/crud-list";
import { ResourceDialog, type Field } from "@/components/admin/resource-dialog";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { JournalCover } from "@/components/site/journal-cover";
import { toast } from "sonner";

type CaseStudy = {
  id: string;
  title: string;
  slug: string;
  category: string;
  context: string;
  challenge: string;
  role: string;
  intervention: string;
  systemBuilt: string;
  outcome: string;
  evidenceStatus: string;
  confidentiality: string;
  featured: boolean;
  readTime: number;
  status: string;
  visibility: string;
  createdAt: string;
  coverImage: string | null;
  coverAlt: string | null;
  coverFocus: string | null;
  coverCaption: string | null;
  coverRatio: string | null;
};

const FIELDS: Field[] = [
  { name: "title", label: "Title", type: "text", required: true },
  { name: "slug", label: "Slug", type: "text", required: true, placeholder: "made from the title when left empty" },
  {
    name: "category",
    label: "Category",
    type: "select",
    required: true,
    options: [
      { value: "education-operations", label: "Education Operations" },
      { value: "ai-crm", label: "AI / CRM" },
      { value: "sales-growth", label: "Sales Growth" },
      { value: "partnerships", label: "Partnerships" },
      { value: "operations", label: "Operations" },
      { value: "strategy", label: "Strategy" },
    ],
  },
  { name: "context", label: "Context", type: "textarea" },
  { name: "challenge", label: "Challenge", type: "textarea" },
  { name: "role", label: "Role", type: "text" },
  { name: "intervention", label: "Intervention", type: "textarea" },
  { name: "systemBuilt", label: "System Built", type: "textarea" },
  { name: "outcome", label: "Outcome", type: "textarea" },
  {
    name: "evidenceStatus",
    label: "Evidence status",
    type: "select",
    options: [
      { value: "unverified", label: "Unverified" },
      { value: "evidence-uploaded", label: "Evidence uploaded" },
      { value: "under-review", label: "Under review" },
      { value: "verified", label: "Verified" },
      { value: "expired", label: "Expired" },
      { value: "rejected", label: "Rejected" },
      { value: "archived", label: "Archived" },
    ],
  },
  {
    name: "confidentiality",
    label: "Confidentiality",
    type: "select",
    options: [
      { value: "public", label: "Public" },
      { value: "partially-anonymized", label: "Partially anonymized" },
      { value: "fully-anonymized", label: "Fully anonymized" },
      { value: "summary-only", label: "Summary only" },
      { value: "private", label: "Private" },
    ],
  },
  { name: "readTime", label: "Read Time (minutes)", type: "number" },
  {
    name: "coverImage",
    label: "Cover image",
    type: "image",
    altKey: "coverAlt",
    focusKey: "coverFocus",
    captionKey: "coverCaption",
    ratioKey: "coverRatio",
    category: "case-study",
    help: "Optional. Shown on the homepage preview, the listing card and the case study page. A case study without a cover is unchanged.",
  },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: [
      { value: "draft", label: "Draft" },
      { value: "review", label: "Review" },
      { value: "approved", label: "Approved" },
      { value: "scheduled", label: "Scheduled" },
      { value: "published", label: "Published" },
      { value: "archived", label: "Archived" },
    ],
    help: "Only “Published” can be seen outside the admin console.",
  },
  {
    name: "visibility",
    label: "Visibility",
    type: "select",
    options: [
      { value: "private", label: "Private — only the admin console" },
      { value: "unlisted", label: "Unlisted — reachable by its address, never listed" },
      { value: "public", label: "Public — listed everywhere" },
    ],
  },
  { name: "featured", label: "Featured", type: "checkbox" },
];

function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

/** The case study as the public page shows it, from the values being edited. */
function CaseStudyPreview({ values }: { values: Record<string, unknown> }) {
  const title = asString(values.title);
  const cover = asString(values.coverImage);
  const sections: [string, string][] = [
    ["Context", asString(values.context)],
    ["Challenge", asString(values.challenge)],
    ["My Role", asString(values.role)],
    ["Intervention", asString(values.intervention)],
    ["System Built", asString(values.systemBuilt)],
    ["Outcome", asString(values.outcome)],
  ];
  return (
    <article className="mx-auto max-w-2xl">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        {asString(values.category) && <Badge variant="outline">{asString(values.category)}</Badge>}
        {asString(values.status) !== "published" && <Badge variant="outline">Not published</Badge>}
        {asString(values.visibility) !== "public" && (
          <Badge variant="outline">{asString(values.visibility) || "private"}</Badge>
        )}
      </div>
      <h2 className="mb-4 text-3xl font-bold tracking-tight">{title || "Untitled"}</h2>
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
      <div className="space-y-4">
        {sections
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <section key={label}>
              <h3 className="mb-1 text-lg font-semibold">{label}</h3>
              <p className="whitespace-pre-wrap leading-relaxed text-foreground/85">{value}</p>
            </section>
          ))}
      </div>
    </article>
  );
}

export default function AdminCaseStudiesPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CaseStudy | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  async function destroy(c: CaseStudy) {
    if (!confirm(`Delete case study "${c.title}"?`)) return;
    try {
      await adminFetch(`/api/v1/admin/case-studies/${c.id}`, { method: "DELETE" });
      toast.success("Case study deleted.");
      setRefreshKey((k) => k + 1);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed."); }
  }

  async function changeStatus(c: CaseStudy, status: string) {
    try {
      const env = await adminFetch(`/api/v1/admin/case-studies/${c.id}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      toast.success(status === "published" ? "Published." : status === "archived" ? "Archived." : "Unpublished.");
      // The status never changes the visibility: say so when nothing is live.
      if (status === "published" && c.visibility === "private") {
        toast.warning("Still private: set its visibility to Public or Unlisted for visitors to see it.");
      }
      const warnings = Array.isArray(env.meta?.warnings) ? (env.meta.warnings as string[]) : [];
      warnings.forEach((warning) => toast.warning(warning));
      setRefreshKey((k) => k + 1);
    } catch (e) { toast.error(e instanceof Error ? e.message : "The change was not saved."); }
  }

  const columns: Column<CaseStudy>[] = [
    { key: "title", label: "Title", render: (c) => (
      <div>
        <div className="font-medium">{c.title} {c.featured && <Badge variant="default" className="ml-1 text-[10px]">Featured</Badge>}</div>
        <div className="text-xs text-muted-foreground font-mono">{c.slug}</div>
      </div>
    )},
    { key: "category", label: "Category", render: (c) => <Badge variant="outline">{c.category}</Badge> },
    { key: "status", label: "Status", render: (c) => (
      <Badge variant={c.status === "published" ? "default" : "secondary"}>{c.status}</Badge>
    )},
    { key: "visibility", label: "Visibility", render: (c) => (
      <Badge variant={c.visibility === "public" ? "default" : "outline"}>{c.visibility}</Badge>
    )},
    { key: "readTime", label: "Read Time", render: (c) => `${c.readTime} min` },
    { key: "createdAt", label: "Created", render: (c) => <span className="text-xs text-muted-foreground">{fmtDate(c.createdAt)}</span> },
  ];

  return (
    <>
      <CrudList<CaseStudy>
        key={refreshKey}
        title="Case Studies"
        subtitle="Long-form CMS for verified case studies — cover, status and visibility"
        endpoint="/api/v1/admin/case-studies"
        columns={columns}
        filters={[
          { label: "Draft", value: "draft", param: "status" },
          { label: "Published", value: "published", param: "status" },
          { label: "Archived", value: "archived", param: "status" },
        ]}
        onCreate={() => { setEditing(null); setDialogOpen(true); }}
        createLabel="Add Case Study"
        extraActions={
          <Button asChild variant="outline" size="sm">
            <Link href="/case-studies" target="_blank">
              View page <ArrowUpRight className="ml-1 h-3 w-3" />
            </Link>
          </Button>
        }
        rowActions={(c) => (
          <div className="flex justify-end gap-1">
            {c.status === "published" ? (
              <Button size="sm" variant="outline" onClick={() => void changeStatus(c, "draft")}>Unpublish</Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => void changeStatus(c, "published")}>
                <Globe className="mr-1 h-3 w-3" /> Publish
              </Button>
            )}
            {c.status !== "archived" && (
              <Button size="sm" variant="ghost" title="Archive" onClick={() => void changeStatus(c, "archived")}>
                <Archive className="h-4 w-4" />
              </Button>
            )}
            <Button size="icon" variant="ghost" aria-label={`Edit ${c.title}`} onClick={() => { setEditing(c); setDialogOpen(true); }}><Pencil className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" aria-label={`Delete ${c.title}`} onClick={() => void destroy(c)}><Trash2 className="h-4 w-4" /></Button>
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
            toast.success(editing ? "Case study updated." : "Draft created. It is private until you publish it.");
            warnings.forEach((warning) => toast.warning(warning));
          }}
          endpoint="/api/v1/admin/case-studies"
          title={editing ? "Edit Case Study" : "Add Case Study"}
          description="Saving keeps the status and visibility you chose. A case study is visible to visitors only when its status is Published and its visibility is Public or Unlisted."
          fields={FIELDS}
          initial={editing ? { ...editing, coverRatio: editing.coverRatio ?? "16:10" } : { status: "draft", visibility: "private", readTime: 8, evidenceStatus: "unverified", confidentiality: "summary-only", coverRatio: "16:10" }}
          id={editing?.id}
          renderPreview={(values) => <CaseStudyPreview values={values} />}
        />
      )}
    </>
  );
}
