"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Plus,
  RefreshCw,
  Download,
  Search,
  AlertTriangle,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  KitHeading,
  Panel,
  Notice,
  KitLoading,
  KitError,
  Field,
  Modal,
  errorMessage,
} from "./shared";
import { toast } from "sonner";

interface CategoryOption {
  id: string;
  label: string;
}

interface ServiceReviewRow {
  id: string;
  slug: string;
  serviceName: string;
  vendorName: string | null;
  category: string;
  subcategory: string | null;
  purpose: string;
  featuresAffected: string;
  integrationType: string;
  officialWebsiteUrl: string | null;
  docsUrl: string | null;
  pricingModel: string;
  estimatedMonthlyCost: string | null;
  billingOwner: string | null;
  paidAccountRequired: boolean;
  accountSignupRequired: boolean;
  legalTermsAcceptanceRequired: boolean;
  dataSentToVendor: string;
  dataReceivedStored: string | null;
  privacyDpaTermsSummary: string | null;
  securityReviewSummary: string | null;
  requiredEnvVars: string | null;
  environmentScope: string;
  fallbackDegradedMode: string | null;
  disableDisconnectProcedure: string | null;
  rollbackRemovalPlan: string | null;
  ownerActionRequired: string | null;
  approvalStatus: string;
  lifecycleState: string;
  isExistingLegacy: boolean;
  integrationRegistryId: string | null;
  conditions: string | null;
  decisionNotes: string | null;
  requestedByName: string | null;
  reviewedByName: string | null;
  approvedByName: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  nextReviewDate: string | null;
  renewalAt: string | null;
  trialExpiryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ReviewEvent {
  id: string;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  fromLifecycle: string | null;
  toLifecycle: string | null;
  note: string | null;
  createdAt: string;
}

interface ReminderRow {
  id: string;
  serviceName: string;
  approvalStatus: string;
  lifecycleState: string;
  reasons: string[];
}

interface ListPayload {
  items: ServiceReviewRow[];
  reminders: ReminderRow[];
  countsByStatus: Record<string, number>;
  categories: CategoryOption[];
  approvalStatuses: string[];
  lifecycleStates: string[];
  permissions: {
    canPropose: boolean;
    canManage: boolean;
    canApprove: boolean;
    isOwner: boolean;
  };
}

function statusBadgeTone(status: string): string {
  if (status.startsWith("approved_")) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300";
  }
  if (status === "pending_review" || status === "needs_owner_info") {
    return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300";
  }
  if (status === "rejected" || status === "suspended" || status === "retired") {
    return "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300";
  }
  return "bg-muted text-muted-foreground border";
}

const INITIAL_PROPOSAL = {
  serviceName: "",
  vendorName: "",
  category: "partner_webhook",
  subcategory: "",
  purpose: "",
  featuresAffected: "",
  integrationType: "api",
  officialWebsiteUrl: "",
  docsUrl: "",
  pricingModel: "free",
  estimatedMonthlyCost: "",
  billingOwner: "",
  paidAccountRequired: false,
  accountSignupRequired: false,
  legalTermsAcceptanceRequired: false,
  dataSentToVendor: "none",
  dataReceivedStored: "",
  privacyDpaTermsSummary: "",
  securityReviewSummary: "",
  requiredEnvVars: "",
  environmentScope: "local, staging",
  fallbackDegradedMode: "",
  disableDisconnectProcedure: "",
  rollbackRemovalPlan: "",
  ownerActionRequired: "",
};

export default function ServiceReviewsKit() {
  const [payload, setPayload] = useState<ListPayload | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [approvalStatus, setApprovalStatus] = useState("all");
  const [origin, setOrigin] = useState("all");

  const [proposeOpen, setProposeOpen] = useState(false);
  const [proposal, setProposal] = useState(INITIAL_PROPOSAL);
  const [busy, setBusy] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<(ServiceReviewRow & { events: ReviewEvent[] }) | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [conditions, setConditions] = useState("");
  const [lifecycleOverride, setLifecycleOverride] = useState("");
  const [ownerSelfOverride, setOwnerSelfOverride] = useState(false);

  async function loadList() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "100" });
      if (query.trim()) params.set("q", query.trim());
      if (category !== "all") params.set("category", category);
      if (approvalStatus !== "all") params.set("approvalStatus", approvalStatus);
      if (origin !== "all") params.set("origin", origin);

      const res = await fetch(`/api/v1/admin/service-reviews?${params.toString()}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to load service reviews.");
      }
      setPayload(json.data as ListPayload);
      setTotal(json.meta?.total ?? json.data.items.length);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, approvalStatus, origin]);

  async function openDetail(id: string) {
    setSelectedId(id);
    setDetail(null);
    try {
      const res = await fetch(`/api/v1/admin/service-reviews/${id}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Could not load detail.");
      setDetail(json.data);
      setDecisionNotes(json.data.decisionNotes || "");
      setConditions(json.data.conditions || "");
      setLifecycleOverride(json.data.lifecycleState || "");
      setOwnerSelfOverride(false);
    } catch (e) {
      toast.error(errorMessage(e));
      setSelectedId(null);
    }
  }

  async function handleSync() {
    setBusy("sync");
    try {
      const res = await fetch("/api/v1/admin/service-reviews/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Sync failed");
      toast.success(`Inventory synchronized (${json.data.total} services tracked).`);
      await loadList();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function submitProposal() {
    setBusy("propose");
    try {
      const res = await fetch("/api/v1/admin/service-reviews", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proposal),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.errors?.[0] ? `${json.message} (${json.errors[0]})` : json.message);
      }
      toast.success("Service review proposal created.");
      setProposeOpen(false);
      setProposal(INITIAL_PROPOSAL);
      await loadList();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function runDecision(action: string) {
    if (!detail) return;
    setBusy(`decision:${action}`);
    try {
      const res = await fetch(`/api/v1/admin/service-reviews/${detail.id}/decision`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          decisionNotes: decisionNotes || undefined,
          conditions: conditions || undefined,
          lifecycleState: lifecycleOverride || undefined,
          ownerSelfApprovalOverride: ownerSelfOverride,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Decision failed");
      }
      toast.success(json.message || "Decision saved.");
      await openDetail(detail.id);
      await loadList();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (loading && !payload) return <KitLoading />;

  const counts = payload?.countsByStatus ?? {};
  const approvedCount =
    (counts.approved_production ?? 0) +
    (counts.approved_free_only ?? 0) +
    (counts.approved_staging_only ?? 0) +
    (counts.approved_with_conditions ?? 0);
  const pendingCount = (counts.pending_review ?? 0) + (counts.needs_owner_info ?? 0);
  const blockedCount = (counts.rejected ?? 0) + (counts.suspended ?? 0) + (counts.retired ?? 0);

  return (
    <div>
      <KitHeading
        title="Service Review & Approval Center"
        description="Central governance registry for third-party APIs, AI providers, messaging gateways, storage, databases, and webhooks. Existing services remain undisturbed while new services require explicit Super Admin / Owner approval before activation."
        badge={`${total} tracked`}
      >
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/v1/admin/service-reviews/export"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            <Download className="size-3.5" />
            Export CSV
          </a>
          {payload?.permissions.canManage && (
            <Button variant="outline" size="sm" disabled={busy === "sync"} onClick={handleSync}>
              {busy === "sync" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Sync Inventory
            </Button>
          )}
          {payload?.permissions.canPropose && (
            <Button size="sm" onClick={() => setProposeOpen(true)}>
              <Plus className="size-3.5" />
              Propose New Service
            </Button>
          )}
        </div>
      </KitHeading>

      {error && <KitError message={error} retry={loadList} />}

      <div className="grid sm:grid-cols-4 gap-4 mb-5">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total inventoried</p>
          <p className="text-2xl font-bold mt-1">{total}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Approved (Free / Staging / Prod)</p>
          <p className="text-2xl font-bold mt-1 text-emerald-600">{approvedCount}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Pending / Owner Info Needed</p>
          <p className="text-2xl font-bold mt-1 text-amber-600">{pendingCount}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Suspended / Rejected / Retired</p>
          <p className="text-2xl font-bold mt-1 text-red-600">{blockedCount}</p>
        </div>
      </div>

      <Notice>
        <strong>Non-blocking legacy guarantee & Owner gate:</strong> Existing integrations already in the codebase are inventoried as{" "}
        <code>existing_legacy_unreviewed</code> and keep operating without interruption. Newly proposed external services cannot be enabled until approved, and any paid billing, vendor signup/legal terms, or customer/student PII transfer requires explicit <strong>OWNER</strong> authorization.
      </Notice>

      {(payload?.reminders?.length ?? 0) > 0 && (
        <Panel className="mt-4 mb-4">
          <div className="p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-xs">
              <AlertTriangle className="size-4 text-amber-600 shrink-0" />
              <span>
                <strong>{payload!.reminders.length} governance review or renewal items</strong> awaiting periodic review, key rotation, or owner sign-off.
              </span>
            </div>
            <Link href="/admin/integrations" className="text-xs font-medium text-blue-600 hover:underline">
              Open Integration Hub →
            </Link>
          </div>
        </Panel>
      )}

      <Panel className="mt-4 mb-5">
        <div className="p-4 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-52">
            <Search className="size-4 absolute left-3 top-2.5 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search service, vendor, purpose, or slug…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void loadList();
              }}
            />
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadList()}>
            Search
          </Button>
          <select
            aria-label="Filter by category"
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All 10 categories</option>
            {(payload?.categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by approval status"
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            value={approvalStatus}
            onChange={(e) => setApprovalStatus(e.target.value)}
          >
            <option value="all">All approval statuses</option>
            {(payload?.approvalStatuses ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by origin"
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
          >
            <option value="all">All origins</option>
            <option value="proposed">Newly proposed</option>
            <option value="legacy">Existing baseline</option>
          </select>
        </div>
      </Panel>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {(payload?.items ?? []).map((row) => {
          const ownerGate =
            row.paidAccountRequired ||
            row.accountSignupRequired ||
            row.legalTermsAcceptanceRequired ||
            row.dataSentToVendor === "customer_student_pii" ||
            row.dataSentToVendor === "sensitive";
          return (
            <article
              key={row.id}
              className="rounded-xl border bg-card p-5 flex flex-col shadow-sm hover:border-primary/40 transition-colors"
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeTone(row.approvalStatus)}`}
                >
                  <ShieldCheck className="size-3" />
                  {row.approvalStatus}
                </span>
                <span className="text-[10px] rounded bg-muted px-2 py-0.5 font-mono">
                  {row.lifecycleState}
                </span>
              </div>

              <h3 className="font-semibold text-sm mt-3">{row.serviceName}</h3>
              <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2 flex-1">
                {row.purpose}
              </p>

              <div className="flex flex-wrap gap-1.5 mt-3 text-[10px]">
                <span className="rounded bg-muted px-1.5 py-0.5">{row.category}</span>
                <span className="rounded bg-muted px-1.5 py-0.5">{row.pricingModel}</span>
                <span className="rounded bg-muted px-1.5 py-0.5">data: {row.dataSentToVendor}</span>
                {row.isExistingLegacy ? (
                  <span className="rounded bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 px-1.5 py-0.5">
                    Baseline inventory
                  </span>
                ) : (
                  <span className="rounded bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300 px-1.5 py-0.5">
                    New proposal
                  </span>
                )}
                {ownerGate && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300 px-1.5 py-0.5">
                    <Lock className="size-2.5" />
                    Owner gate
                  </span>
                )}
              </div>

              {row.requiredEnvVars && (
                <p className="text-[10px] font-mono text-muted-foreground mt-2 truncate">
                  Env: {row.requiredEnvVars}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t">
                <div className="flex gap-2">
                  {row.officialWebsiteUrl && (
                    <a
                      href={row.officialWebsiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                    >
                      <ExternalLink className="size-3" />
                      Site
                    </a>
                  )}
                </div>
                <Button size="sm" variant="outline" onClick={() => void openDetail(row.id)}>
                  Review & Decide
                </Button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Propose New Service Modal */}
      <Modal
        open={proposeOpen}
        onClose={() => setProposeOpen(false)}
        title="Propose External Service for Review"
      >
        <div className="space-y-3 max-h-[75vh] overflow-y-auto pr-1">
          <Notice tone="info">
            Enter environment variable <strong>names only</strong> (never paste live API keys or secrets). Paid services, vendor signups, legal terms, or PII transfers require final OWNER approval.
          </Notice>
          <Field label="Service Name *">
            <Input
              value={proposal.serviceName}
              onChange={(e) => setProposal({ ...proposal, serviceName: e.target.value })}
              placeholder="e.g. Postmark Transactional Email"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vendor Name">
              <Input
                value={proposal.vendorName}
                onChange={(e) => setProposal({ ...proposal, vendorName: e.target.value })}
                placeholder="ActiveCampaign, LLC"
              />
            </Field>
            <Field label="Category *">
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={proposal.category}
                onChange={(e) => setProposal({ ...proposal, category: e.target.value })}
              >
                {(payload?.categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Business Purpose & Justification *">
            <Input
              value={proposal.purpose}
              onChange={(e) => setProposal({ ...proposal, purpose: e.target.value })}
              placeholder="Why is this service needed and what problem does it solve?"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Features / Modules Affected">
              <Input
                value={proposal.featuresAffected}
                onChange={(e) => setProposal({ ...proposal, featuresAffected: e.target.value })}
                placeholder="Newsletter, CRM notifications"
              />
            </Field>
            <Field label="Integration Type">
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={proposal.integrationType}
                onChange={(e) => setProposal({ ...proposal, integrationType: e.target.value })}
              >
                {["api", "sdk", "oauth", "webhook", "smtp", "hosted_embed", "dns", "cli", "self_hosted"].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Official Website URL">
              <Input
                value={proposal.officialWebsiteUrl}
                onChange={(e) => setProposal({ ...proposal, officialWebsiteUrl: e.target.value })}
                placeholder="https://example.com"
              />
            </Field>
            <Field label="Documentation URL">
              <Input
                value={proposal.docsUrl}
                onChange={(e) => setProposal({ ...proposal, docsUrl: e.target.value })}
                placeholder="https://docs.example.com"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pricing Model">
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={proposal.pricingModel}
                onChange={(e) => setProposal({ ...proposal, pricingModel: e.target.value })}
              >
                {["free", "free_tier", "trial", "paid", "self_hosted", "usage_based"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Data Sent to Vendor">
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={proposal.dataSentToVendor}
                onChange={(e) => setProposal({ ...proposal, dataSentToVendor: e.target.value })}
              >
                {["none", "public", "operational", "staff", "customer_student_pii", "sensitive"].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-4 py-1 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={proposal.paidAccountRequired}
                onChange={(e) => setProposal({ ...proposal, paidAccountRequired: e.target.checked })}
              />
              Paid billing required
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={proposal.accountSignupRequired}
                onChange={(e) => setProposal({ ...proposal, accountSignupRequired: e.target.checked })}
              />
              New vendor signup required
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={proposal.legalTermsAcceptanceRequired}
                onChange={(e) =>
                  setProposal({ ...proposal, legalTermsAcceptanceRequired: e.target.checked })
                }
              />
              Legal / DPA terms required
            </label>
          </div>
          <Field
            label="Required Env Var Names (UPPERCASE_NAMES only — NEVER values)"
            hint="Comma-separated names, e.g. POSTMARK_SERVER_TOKEN, POSTMARK_FROM"
          >
            <Input
              value={proposal.requiredEnvVars}
              onChange={(e) => setProposal({ ...proposal, requiredEnvVars: e.target.value })}
              placeholder="SERVICE_API_KEY, SERVICE_WEBHOOK_SECRET"
            />
          </Field>
          <Field label="Security Review Summary (TLS, HMAC, SSRF, secret storage)">
            <Input
              value={proposal.securityReviewSummary}
              onChange={(e) => setProposal({ ...proposal, securityReviewSummary: e.target.value })}
              placeholder="HTTPS-only, encrypted Setting envelope, signed webhooks"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fallback / Degraded Mode">
              <Input
                value={proposal.fallbackDegradedMode}
                onChange={(e) => setProposal({ ...proposal, fallbackDegradedMode: e.target.value })}
                placeholder="Queues locally if unavailable"
              />
            </Field>
            <Field label="Disable / Rollback Plan">
              <Input
                value={proposal.disableDisconnectProcedure}
                onChange={(e) =>
                  setProposal({ ...proposal, disableDisconnectProcedure: e.target.value })
                }
                placeholder="Emergency pause in Service Reviews"
              />
            </Field>
          </div>
          <Button className="w-full" disabled={busy === "propose"} onClick={submitProposal}>
            {busy === "propose" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Save Service Review Proposal
          </Button>
        </div>
      </Modal>

      {/* Review Detail & Governance Decision Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setDetail(null);
        }}
        title={detail ? `Governance Review — ${detail.serviceName}` : "Loading review…"}
      >
        {!detail ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4 max-h-[78vh] overflow-y-auto pr-1 text-xs">
            <div className="flex flex-wrap gap-2 items-center">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${statusBadgeTone(detail.approvalStatus)}`}
              >
                {detail.approvalStatus}
              </span>
              <span className="rounded bg-muted px-2 py-0.5 font-mono">{detail.lifecycleState}</span>
              <span className="rounded bg-muted px-2 py-0.5">pricing: {detail.pricingModel}</span>
              <span className="rounded bg-muted px-2 py-0.5">data: {detail.dataSentToVendor}</span>
            </div>

            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
              <p>
                <strong>Purpose:</strong> {detail.purpose}
              </p>
              {detail.featuresAffected && (
                <p>
                  <strong>Features affected:</strong> {detail.featuresAffected}
                </p>
              )}
              {detail.securityReviewSummary && (
                <p>
                  <strong>Security summary:</strong> {detail.securityReviewSummary}
                </p>
              )}
              {detail.requiredEnvVars && (
                <p>
                  <strong>Env vars (names only):</strong>{" "}
                  <code className="font-mono">{detail.requiredEnvVars}</code>
                </p>
              )}
              {detail.fallbackDegradedMode && (
                <p>
                  <strong>Fallback mode:</strong> {detail.fallbackDegradedMode}
                </p>
              )}
              {detail.disableDisconnectProcedure && (
                <p>
                  <strong>Disconnect procedure:</strong> {detail.disableDisconnectProcedure}
                </p>
              )}
              <p className="text-muted-foreground">
                Paid required: <strong>{detail.paidAccountRequired ? "Yes" : "No"}</strong> · Signup required:{" "}
                <strong>{detail.accountSignupRequired ? "Yes" : "No"}</strong> · Legal terms:{" "}
                <strong>{detail.legalTermsAcceptanceRequired ? "Yes" : "No"}</strong>
              </p>
            </div>

            <Field label="Decision / Audit Notes">
              <Input
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                placeholder="Reason for approval, rejection, conditions, or suspension…"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Approval Conditions (optional)">
                <Input
                  value={conditions}
                  onChange={(e) => setConditions(e.target.value)}
                  placeholder="e.g. Free tier only; max 100 req/day"
                />
              </Field>
              <Field label="Lifecycle State">
                <select
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                  value={lifecycleOverride}
                  onChange={(e) => setLifecycleOverride(e.target.value)}
                >
                  {(payload?.lifecycleStates ?? []).map((ls) => (
                    <option key={ls} value={ls}>
                      {ls}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {payload?.permissions.isOwner && (
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={ownerSelfOverride}
                  onChange={(e) => setOwnerSelfOverride(e.target.checked)}
                />
                Sole-Owner self-proposal override (requires ≥10 char audit note)
              </label>
            )}

            <div className="flex flex-wrap gap-2 pt-2 border-t">
              {payload?.permissions.canPropose && detail.approvalStatus === "draft" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void runDecision("submit_for_review")}
                >
                  <Clock className="size-3.5" />
                  Submit for Review
                </Button>
              )}

              {payload?.permissions.canApprove && (
                <>
                  {!detail.paidAccountRequired && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void runDecision("approve_free_only")}
                    >
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      Approve Free-Only
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("approve_staging_only")}
                  >
                    <CheckCircle2 className="size-3.5 text-blue-600" />
                    Approve Staging-Only
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void runDecision("approve_production")}
                  >
                    <ShieldCheck className="size-3.5" />
                    Approve Production
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("approve_with_conditions")}
                  >
                    Approve w/ Conditions
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("request_owner_info")}
                  >
                    Needs Owner Info
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("emergency_pause")}
                  >
                    <PauseCircle className="size-3.5 text-amber-600" />
                    Emergency Pause
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("reject")}
                  >
                    <XCircle className="size-3.5 text-red-600" />
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void runDecision("retire")}
                  >
                    Retire
                  </Button>
                </>
              )}
            </div>

            {detail.events?.length > 0 && (
              <div className="pt-3 border-t space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <History className="size-3.5" />
                  Immutable Governance Audit Trail ({detail.events.length})
                </p>
                <div className="space-y-1.5">
                  {detail.events.map((ev) => (
                    <div key={ev.id} className="rounded border bg-muted/20 px-2.5 py-1.5">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">
                          {ev.action} ({ev.fromStatus ?? "none"} → {ev.toStatus ?? "—"})
                        </span>
                        <span className="text-muted-foreground">
                          {new Date(ev.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-muted-foreground">
                        By {ev.actorName || "System"} ({ev.actorRole || "system"})
                        {ev.note ? ` — ${ev.note}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
