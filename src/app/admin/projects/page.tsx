"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { Trash2, Pencil, Eye } from "lucide-react";
import { CrudList, type Column } from "@/components/admin/crud-list";
import { WorkspaceFrame } from "@/components/admin/workspace-frame";
import { ResourceDialog, type Field } from "@/components/admin/resource-dialog";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { projectCover, type ProjectRecord } from "@/lib/projects/content";
import { toast } from "sonner";

type Project = {
  id: string; name: string; slug: string; category: string; status: string;
  featured: boolean; visibility: string; createdAt: string;
  startDate: string | null; endDate: string | null;
} & Record<string, unknown>;

const STATUS_OPTIONS = [
  { value: "planned", label: "Planned" },
  { value: "in-testing", label: "In Testing" },
  { value: "connected", label: "Connected" },
  { value: "active", label: "Active" },
  { value: "on-hold", label: "On Hold" },
];

const LINE_HELP =
  "One item per line. Start a line with [implemented], [tested], [in-testing], [planned] or [experimental] to tag its stage. A short title before ' — ' becomes the card title.";

const FIELDS: Field[] = [
  // ── Basics ──────────────────────────────────────────────────────────
  { name: "name", label: "Project Name", type: "text", required: true, group: "Basics" },
  { name: "slug", label: "Slug", type: "text", required: true, placeholder: "auto-generated from name", group: "Basics" },
  { name: "category", label: "Category", type: "select", required: true, group: "Basics", options: [
    { value: "education", label: "Education" },
    { value: "ai", label: "AI" },
    { value: "software", label: "Software" },
    { value: "crm", label: "CRM" },
    { value: "automation", label: "Automation" },
    { value: "marketing", label: "Marketing" },
    { value: "research", label: "Research" },
    { value: "professional-brand", label: "Professional Brand" },
    { value: "client-work", label: "Client Work" },
  ] },
  { name: "subtitle", label: "Subtitle", type: "text", group: "Basics" },
  { name: "shortDescription", label: "Short Description", type: "text", required: true, group: "Basics" },
  { name: "fullDescription", label: "Full Description (overview)", type: "textarea", rows: 6, group: "Basics" },
  { name: "status", label: "Status", type: "select", options: STATUS_OPTIONS, group: "Basics" },
  { name: "visibility", label: "Visibility", type: "select", group: "Basics", options: [
    { value: "public", label: "Public" },
    { value: "private", label: "Private" },
  ] },
  { name: "featured", label: "Featured", type: "checkbox", group: "Basics" },
  { name: "approvedUrl", label: "Approved live address", type: "url", group: "Basics" },
  { name: "startDate", label: "Start date", type: "date", group: "Basics" },
  { name: "endDate", label: "End date", type: "date", group: "Basics" },

  // ── Pictures ────────────────────────────────────────────────────────
  { name: "coverMedia", label: "Cover picture (cards and lists)", type: "image", group: "Pictures", category: "projects",
    altKey: "coverAlt", focusKey: "coverFocus", captionKey: "coverCaption", ratioKey: "coverRatio" },
  { name: "heroImage", label: "Hero picture (project page)", type: "image", group: "Pictures", category: "projects",
    altKey: "heroAlt", focusKey: "heroFocus", captionKey: "heroCaption", ratioKey: "heroRatio",
    help: "Leave empty to use the cover picture at the top of the project page." },
  { name: "heroMobileImage", label: "Phone version of the hero", type: "image", group: "Pictures", category: "projects",
    altKey: "heroMobileAlt",
    help: "Optional. Used on screens under 640px when cropping the hero would cut the subject." },
  { name: "galleryItems", label: "Screenshots, demos and inline pictures", type: "project-gallery", group: "Pictures", category: "projects",
    help: "Each picture can carry alt text, a focal point, a caption, a credit, a phone version and the part of the page it belongs to. The order here is the order on the page." },

  // ── Case study ──────────────────────────────────────────────────────
  { name: "businessProblem", label: "The problem", type: "textarea", group: "Case study" },
  { name: "objectives", label: "Objectives", type: "textarea", group: "Case study" },
  { name: "solution", label: "The solution", type: "textarea", group: "Case study" },
  { name: "architecture", label: "Architecture and system design", type: "textarea", rows: 6, group: "Case study" },
  { name: "technologies", label: "Technologies (comma separated)", type: "text", group: "Case study" },
  { name: "modules", label: "Modules and features", type: "textarea", rows: 6, group: "Case study", help: LINE_HELP },
  { name: "workflows", label: "AI integrations and workflows", type: "textarea", rows: 6, group: "Case study", help: LINE_HELP },
  { name: "approvedRole", label: "Al Aminn's role", type: "text", group: "Case study" },
  { name: "responsibilities", label: "Responsibilities", type: "textarea", group: "Case study", help: LINE_HELP },
  { name: "challenges", label: "Challenges and solutions", type: "textarea", rows: 6, group: "Case study", help: LINE_HELP },
  { name: "outcomes", label: "Outcomes", type: "textarea", group: "Case study" },
  { name: "outputs", label: "What it produces", type: "textarea", group: "Case study", help: LINE_HELP },
  { name: "roadmap", label: "Roadmap", type: "textarea", group: "Case study", help: LINE_HELP },
  { name: "evidenceStatus", label: "Evidence status", type: "select", group: "Case study", options: [
    { value: "unverified", label: "Unverified" },
    { value: "evidence-uploaded", label: "Evidence uploaded" },
    { value: "under-review", label: "Under review" },
    { value: "verified", label: "Verified" },
    { value: "expired", label: "Expired" },
    { value: "rejected", label: "Rejected" },
    { value: "archived", label: "Archived" },
  ] },
  { name: "confidentiality", label: "Confidentiality", type: "select", group: "Case study", options: [
    { value: "public", label: "Public" },
    { value: "partially-anonymized", label: "Partly anonymised" },
    { value: "fully-anonymized", label: "Fully anonymised" },
    { value: "summary-only", label: "Summary only" },
    { value: "private", label: "Private" },
  ] },
];

/** The form's starting values: a record's own fields, with dates as `YYYY-MM-DD`. */
function toInitial(project: Project | null): Record<string, unknown> {
  if (!project) return {};
  return {
    ...project,
    startDate: project.startDate ? String(project.startDate).slice(0, 10) : "",
    endDate: project.endDate ? String(project.endDate).slice(0, 10) : "",
  };
}

function AdminProjectsBody() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  async function destroy(p: Project) {
    if (!confirm(`Delete project "${p.name}"?`)) return;
    try {
      await adminFetch(`/api/v1/admin/projects/${p.id}`, { method: "DELETE" });
      toast.success("Project deleted.");
      setRefreshKey((k) => k + 1);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed."); }
  }

  const columns: Column<Project>[] = [
    { key: "cover", label: "Picture", render: (p) => {
      const cover = projectCover(p as unknown as ProjectRecord);
      return cover ? (
        <img
          src={cover.url}
          alt=""
          className="h-10 w-16 rounded border object-cover"
          style={cover.focus ? { objectPosition: cover.focus } : undefined}
        />
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      );
    } },
    { key: "name", label: "Project", render: (p) => (
      <div>
        <div className="font-medium">{p.name} {p.featured && <Badge variant="default" className="ml-1 text-[10px]">Featured</Badge>}</div>
        <div className="text-xs text-muted-foreground font-mono">{p.slug}</div>
      </div>
    )},
    { key: "category", label: "Category", render: (p) => <Badge variant="outline">{p.category}</Badge> },
    { key: "status", label: "Status", render: (p) => <Badge variant="secondary">{p.status}</Badge> },
    { key: "visibility", label: "Visibility", render: (p) => p.visibility },
    { key: "createdAt", label: "Created", render: (p) => <span className="text-xs text-muted-foreground">{fmtDate(p.createdAt)}</span> },
  ];

  return (
    <>
      <CrudList<Project>
        key={refreshKey}
        title="Projects"
        headingAs="h2"
        subtitle="Project portfolio and ecosystem initiatives"
        endpoint="/api/v1/admin/projects"
        columns={columns}
        filters={[
          { label: "Education", value: "education", param: "category" },
          { label: "AI", value: "ai", param: "category" },
          { label: "Software", value: "software", param: "category" },
          { label: "CRM", value: "crm", param: "category" },
          { label: "Active", value: "active", param: "status" },
          { label: "Planned", value: "planned", param: "status" },
        ]}
        onCreate={() => { setEditing(null); setDialogOpen(true); }}
        createLabel="Add Project"
        rowActions={(p) => (
          <div className="flex justify-end gap-1">
            <Button size="icon" variant="ghost" aria-label={`Preview ${p.name}`} asChild>
              <Link href={`/projects/${p.slug}?preview=1`} target="_blank" rel="noopener noreferrer">
                <Eye className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => { setEditing(p); setDialogOpen(true); }}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
            <Button size="icon" variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => destroy(p)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        )}
      />
      {dialogOpen && (
        <ResourceDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onSaved={() => { setDialogOpen(false); setRefreshKey((k) => k + 1); toast.success(editing ? "Project updated." : "Project created."); }}
          endpoint="/api/v1/admin/projects"
          title={editing ? "Edit Project" : "Add Project"}
          description="Fill in the fields below. Required fields are marked with *. A part of the case study that is left empty is shown as not published yet — nothing is filled in automatically."
          fields={FIELDS}
          initial={toInitial(editing)}
          id={editing?.id}
        />
      )}
    </>
  );
}

export default function AdminProjectsPage() {
  return (
    <WorkspaceFrame id="projects">
      <AdminProjectsBody />
    </WorkspaceFrame>
  );
}
