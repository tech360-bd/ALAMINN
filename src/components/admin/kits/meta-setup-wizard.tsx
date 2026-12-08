"use client";

import { useState } from "react";
import Link from "next/link";
import { Clipboard, Dices, Download, ExternalLink, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminFetch } from "@/components/admin/lib";
import { Notice, Panel, SelectField, StatusBadge, errorMessage, useKitResource } from "./shared";

type Setup = {
  application: {
    appId: string | null; appIdConfigured: boolean; appIdSource: string;
    appSecretConfigured: boolean; appSecretSource: string; webhookVerifyTokenConfigured: boolean; webhookVerifyTokenSource: string;
    callbackUrl: string; webhookCallbackUrls: { facebook: string; instagram: string }; environmentSecretMismatch: boolean;
  };
  verification: {
    redirectUriValidatedAt: string | null; webhookChallengeVerifiedAt: { facebook: string | null; instagram: string | null };
    dashboardSubscriptions: null | { at?: string; ok?: boolean; error?: string; page?: { active: boolean; callbackMatches: boolean; fields: string[] }; instagram?: { status: string; fields: string[] } };
    lastDiscovery: { at?: string; count?: number; grantedScopes?: string[] };
    lastSelection: { at?: string; connected?: number; failed?: number };
    checklist: Record<string, boolean>; checklistTimestamps: Record<string, string | null>; metaApprovalStatus: string; businessVerificationStatus: string;
    sandboxAttestedAt: string | null; testResourceIds: string[];
  };
  resources: Array<{ id: string; platform: string; externalId: string; displayName: string; status: string; hasEncryptedToken: boolean; tokenExpiresAt: string | null; capabilities: string[]; webhookVerified: boolean; lastHealthAt: string | null }>;
  evidence: { sandboxResourceCount: number; webhookDeliveryVerified: boolean; acceptedSignedWebhookCount: number; webhookProcessedCount: number; webhookDuplicateCount: number; webhookFailureCount: number; latestWebhookAt: string | null; publishingVerified: boolean; publishedObjectCount: number; latestPublishedAt: string | null };
  tokenStorage: { databaseConnected: boolean; encryptionHealthy: boolean; encryptionKeyMode: string; encryptionEnvelope: string | null; metaResourcesWithTokens: number; encryptedTokens: number; unreadableOrUnencryptedTokens: number };
};
type Payload = { setup: Setup; oauth: { connected: boolean; reauthorizeRequired: boolean; accountId: string | null; accountName: string | null; expiresAt: string | null; grantedScopes: string[] }; permissionProfile: string[]; governance: { reviewId: string; status: string; approved: boolean } };

const CHECKLIST: Array<{ key: string; title: string; status: string; help: string }> = [
  { key: "appCreated", title: "Meta application created", status: "Owner once", help: "Create/select one app in Meta Developers and add Facebook Login for Business / Instagram professional-account use case." },
  { key: "productsConfigured", title: "OAuth products and scopes configured", status: "Owner once", help: "Enable the required use case and request only the permissions shown below. Verify test users and app mode." },
  { key: "redirectUriAllowlisted", title: "OAuth callback allowlisted", status: "Owner once · callback auto-check", help: "Add the exact generated callback URI to Meta's Valid OAuth Redirect URIs. A successful OAuth return independently verifies that Meta accepted the redirect at that time." },
  { key: "pageWebhookConfigured", title: "Page Webhooks callback and feed field", status: "Owner once · read-only check", help: "In Meta App Dashboard → Webhooks → Page, set the generated Facebook callback and verify token, enable feed, then install the app on the test Page. The read-only check below verifies app-level Page subscription state." },
  { key: "instagramWebhookConfigured", title: "Instagram Webhooks callback and comments field", status: "Owner once · manual Dashboard check", help: "Configure the Instagram object and comments field in Meta Dashboard using the generated Instagram callback and same verify token. Meta's app subscriptions endpoint does not enumerate Instagram fields; this remains owner-confirmed." },
];

function date(value: string | null | undefined) { return value ? new Date(value).toLocaleString() : "Not recorded"; }
function State({ value }: { value: string }) { return <StatusBadge status={value} />; }

export default function MetaSetupWizard() {
  const { data, error, loading, refresh } = useKitResource<Payload>("/api/v1/admin/integrations/meta/setup");
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checklistBusy, setChecklistBusy] = useState(false);
  const [sandboxIds, setSandboxIds] = useState<string[] | null>(null);
  const [sandboxAttested, setSandboxAttested] = useState(false);
  const [approvalsBusy, setApprovalsBusy] = useState(false);
  const setup = data?.setup;
  const connectedResources = (setup?.resources ?? []).filter((resource) => resource.status === "connected");

  async function save(values: Record<string, unknown>, success: string) {
    setSaving(true);
    try {
      await adminFetch("/api/v1/admin/integrations/meta/setup", { method: "PUT", body: JSON.stringify(values) });
      toast.success(success);
      setAppSecret(""); setVerifyToken(""); setAppId("");
      await refresh(true);
    } catch (cause) { toast.error(errorMessage(cause)); }
    finally { setSaving(false); }
  }

  async function saveCredentials() {
    if (!appId.trim() && !appSecret.trim() && !verifyToken.trim()) { toast.error("Enter an App ID or a new secret value to save."); return; }
    await save({ appId, appSecret, webhookVerifyToken: verifyToken }, "Meta app configuration saved securely. Secret inputs have been cleared.");
  }

  async function verifyDashboard() {
    setChecking(true);
    try {
      const result = await adminFetch<{ ok: boolean; error?: string }>("/api/v1/admin/integrations/meta/setup/verify", { method: "POST", body: "{}" });
      if (result.data.ok) toast.success("Meta Page Webhooks callback and feed subscription are active.");
      else toast.error(result.data.error || result.message || "Meta Dashboard configuration needs attention.");
      await refresh(true);
    } catch (cause) { toast.error(errorMessage(cause)); }
    finally { setChecking(false); }
  }

  async function confirmChecklist(key: string, value: boolean) {
    setChecklistBusy(true);
    try { await adminFetch("/api/v1/admin/integrations/meta/setup", { method: "PUT", body: JSON.stringify({ checklist: { [key]: value } }) }); await refresh(true); }
    catch (cause) { toast.error(errorMessage(cause)); }
    finally { setChecklistBusy(false); }
  }

  async function updateApproval(field: "approvalStatus" | "businessVerificationStatus", value: string) {
    setApprovalsBusy(true);
    try { await adminFetch("/api/v1/admin/integrations/meta/setup", { method: "PUT", body: JSON.stringify({ [field]: value }) }); await refresh(true); toast.success("Owner-reported Meta status saved; this is not an automated Meta approval check."); }
    catch (cause) { toast.error(errorMessage(cause)); }
    finally { setApprovalsBusy(false); }
  }

  async function markSandboxResources() {
    const selectedIds = sandboxIds ?? setup?.verification.testResourceIds ?? [];
    if (selectedIds.length && !sandboxAttested && !setup?.verification.sandboxAttestedAt) { toast.error("Confirm the selected resources are isolated test accounts without real public/customer audiences."); return; }
    await save({ sandboxResourceIds: selectedIds, sandboxAttested: sandboxAttested || Boolean(setup?.verification.sandboxAttestedAt) }, "Sandbox resource designation saved.");
  }

  async function checkCopy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); toast.success(`${label} copied.`); }
    catch { toast.error("Clipboard is unavailable; select and copy the displayed value."); }
  }

  function generateVerifyToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    setVerifyToken(btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""));
  }

  async function downloadReport() {
    try {
      const response = await fetch("/api/v1/admin/integrations/meta/setup/report", { credentials: "include", cache: "no-store" });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.message || `HTTP ${response.status}`); }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `alaminn-meta-verification-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Sanitized Meta verification report downloaded.");
    } catch (cause) { toast.error(errorMessage(cause)); }
  }

  if (loading && !data) return <Panel title="Meta setup wizard"><div className="p-5 text-sm text-muted-foreground">Loading secure Meta setup status…</div></Panel>;
  return <Panel title="Meta sandbox setup wizard" description="Owner-only setup and verification for the existing Meta OAuth and Social Command Center integration." actions={<Button variant="outline" size="sm" disabled={loading} onClick={() => void refresh(true)}><RefreshCw className="size-3.5" />Refresh status</Button>}>
    <div className="p-4 space-y-5">
      {error && <Notice tone="error">{error}</Notice>}
      <Notice tone="warning"><strong>No live provider evidence is implied here.</strong> This wizard reports local configuration, owner attestations and explicitly requested read-only Meta checks. No credentials or approved test resources were available during implementation; OAuth, webhook delivery and publishing still require real sandbox verification. It will not publish or trigger a public event.</Notice>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-sm">1. Meta app credentials (encrypted at rest)</h3><p className="text-[11px] text-muted-foreground mt-1">App Secret and webhook verify token are never read back to the browser. Leave secret inputs blank to keep the saved value; enter a replacement to rotate.</p></div><State value={setup?.application.appIdConfigured && setup.application.appSecretConfigured ? "configured" : "configuration required"} /></div>
        <div className="grid md:grid-cols-3 gap-3">
          <label className="space-y-1 text-xs font-medium">App ID <Input value={appId} onChange={(event) => setAppId(event.target.value)} placeholder={setup?.application.appId ? `${setup.application.appId} (${setup.application.appIdSource})` : "Numeric Meta App ID"} disabled={setup?.application.appIdSource === "environment"} autoComplete="off" /></label>
          <label className="space-y-1 text-xs font-medium">App Secret <Input type="password" value={appSecret} onChange={(event) => setAppSecret(event.target.value)} placeholder={setup?.application.appSecretConfigured ? `Saved encrypted (${setup.application.appSecretSource}); blank keeps it` : "Enter App Secret"} disabled={setup?.application.appSecretSource === "environment"} autoComplete="new-password" /></label>
          <div className="space-y-1"><label className="text-xs font-medium" htmlFor="meta-webhook-verify-token">Webhook Verify Token</label><Input id="meta-webhook-verify-token" type="password" value={verifyToken} onChange={(event) => setVerifyToken(event.target.value)} placeholder={setup?.application.webhookVerifyTokenConfigured ? `Saved encrypted (${setup.application.webhookVerifyTokenSource}); blank keeps it` : "Generate or enter a 16+ character token"} disabled={setup?.application.webhookVerifyTokenSource === "environment"} autoComplete="new-password" /><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={setup?.application.webhookVerifyTokenSource === "environment"} onClick={generateVerifyToken}><Dices className="size-3.5" />Generate</Button><Button type="button" size="sm" variant="outline" disabled={!verifyToken} onClick={() => void checkCopy(verifyToken, "Webhook Verify Token") }><Clipboard className="size-3.5" />Copy entered token</Button></div></div>
        </div>
        {(setup?.application.appIdSource === "environment" || setup?.application.appSecretSource === "environment" || setup?.application.webhookVerifyTokenSource === "environment") && <p className="text-[11px] text-muted-foreground">Some values are deployment-environment managed and read-only here. Rotate those only through the approved server secret manager; do not paste deployment master keys into ALAMINN or chat.</p>}
        {setup?.application.environmentSecretMismatch && <Notice tone="error">`INTEGRATION_OAUTH_META_CLIENT_SECRET` and `META_APP_SECRET` differ. OAuth and webhook signing may use different Meta apps. Align them in the approved secret manager.</Notice>}
        <Button type="button" size="sm" disabled={saving} onClick={() => void saveCredentials()}>{saving ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}{setup?.application.appSecretConfigured ? "Save / rotate entered values" : "Save encrypted app configuration"}</Button>
        <div className="grid sm:grid-cols-2 gap-2 text-[11px] text-muted-foreground"><p>Encrypted settings: {setup?.application.appIdSource === "dashboard" || setup?.application.appSecretSource === "dashboard" ? "dashboard-managed fields use the existing AES-GCM secret envelope" : "no dashboard-managed credential saved"}</p><p>Encryption/storage health: {setup?.tokenStorage.encryptionHealthy ? `healthy · ${setup.tokenStorage.encryptionKeyMode} · ${setup.tokenStorage.encryptionEnvelope}` : "failed — configure the existing server-side encryption key"} · DB {setup?.tokenStorage.databaseConnected ? "reachable" : "unavailable"} · encrypted social tokens {setup?.tokenStorage.encryptedTokens}/{setup?.tokenStorage.metaResourcesWithTokens}</p></div>
        {(!setup?.tokenStorage.encryptionHealthy || setup.tokenStorage.encryptionKeyMode !== "dedicated") && <Notice tone="warning"><strong>Secure bootstrap required before dashboard secret entry.</strong> Configure <code>INTEGRATION_ENCRYPTION_KEY</code> in the server secret manager (at least 32 random bytes, distinct from <code>AUTH_SECRET</code>/<code>JWT_SECRET</code>), restart only through the approved operational process, then confirm the health probe reports a dedicated working key. Do not paste that key here. Until then, app secrets and webhook tokens must not be entered through this page; use the approved server secret manager with Meta values there.</Notice>}
        {setup?.tokenStorage.unreadableOrUnencryptedTokens ? <Notice tone="error">{setup.tokenStorage.unreadableOrUnencryptedTokens} Meta SocialAccount token(s) are unreadable or not encrypted. Do not publish; have the owner review encryption-key configuration and existing token rotation procedures.</Notice> : null}
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-sm">2. Exact callback URLs</h3><State value={setup?.verification.redirectUriValidatedAt ? "provider callback verified" : "owner configuration required"} /></div>
        {[
          ["OAuth Redirect URI", setup?.application.callbackUrl ?? ""],
          ["Facebook Webhook Callback", setup?.application.webhookCallbackUrls.facebook ?? ""],
          ["Instagram Webhook Callback", setup?.application.webhookCallbackUrls.instagram ?? ""],
        ].map(([label, value]) => <div key={label} className="flex flex-wrap items-center gap-2 rounded border p-2"><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold">{label}</p><code className="block text-[10px] break-all text-muted-foreground">{value}</code></div><Button type="button" size="sm" variant="outline" disabled={!value} onClick={() => void checkCopy(value, label)}><Clipboard className="size-3.5" />Copy</Button></div>)}
        <p className="text-[11px] text-muted-foreground">OAuth callback acceptance is recorded after a real consent callback succeeds ({date(setup?.verification.redirectUriValidatedAt)}). Meta does not expose an endpoint that reads the redirect allowlist, so an owner must add the exact URI in App Dashboard first.</p>
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-sm">3. Meta Webhooks configuration</h3><p className="text-[11px] text-muted-foreground mt-1">GET challenge timestamps come only from valid Meta verification-token requests. Delivery status requires a separately received, signature-verified event.</p></div><Button type="button" size="sm" variant="outline" disabled={checking || !setup?.application.appSecretConfigured || !setup.application.appIdConfigured} onClick={() => void verifyDashboard()}>{checking ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}Check Meta Page subscription</Button></div>
        <div className="grid md:grid-cols-2 gap-3">
          <div className="rounded border p-3 text-xs"><div className="flex justify-between"><strong>Facebook Page object</strong><State value={setup?.verification.dashboardSubscriptions?.page?.active && setup?.verification.dashboardSubscriptions?.page?.callbackMatches && setup?.verification.dashboardSubscriptions?.page?.fields.includes("feed") ? "configured" : "configuration required"} /></div><p className="mt-2">Dashboard fields: {setup?.verification.dashboardSubscriptions?.page?.fields?.join(", ") || "not read/verified"}</p><p>Callback match: {setup?.verification.dashboardSubscriptions?.page?.callbackMatches ? "yes" : "no"}</p><p>Challenge verified: {date(setup?.verification.webhookChallengeVerifiedAt.facebook)}</p></div>
          <div className="rounded border p-3 text-xs"><div className="flex justify-between"><strong>Instagram object</strong><State value={setup?.verification.checklist.instagramWebhookConfigured ? "owner-confirmed" : "manual Dashboard step"} /></div><p className="mt-2">Fields required by current supported flow: comments</p><p>Challenge verified: {date(setup?.verification.webhookChallengeVerifiedAt.instagram)}</p><p>App-level Instagram fields are not exposed by the Meta App Subscriptions endpoint; confirmation remains manual.</p></div>
        </div>
        {setup?.verification.dashboardSubscriptions?.error && <Notice tone="warning">{setup.verification.dashboardSubscriptions.error}</Notice>}
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <h3 className="font-semibold text-sm">4. One-time Meta Dashboard checklist</h3>
        <p className="text-[11px] text-muted-foreground">Checked items are owner-confirmed statements, not automatic Meta approval. Statuses are deliberately distinguished from API evidence.</p>
        {CHECKLIST.map((item) => <label key={item.key} className="flex gap-3 items-start rounded border p-3"><input className="mt-0.5" type="checkbox" checked={setup?.verification.checklist[item.key] === true} disabled={checklistBusy} onChange={(event) => void confirmChecklist(item.key, event.target.checked)} /><span className="flex-1"><span className="flex flex-wrap justify-between gap-2 text-xs font-semibold">{item.title}<span className="text-muted-foreground">{item.status}</span></span><span className="block text-[11px] text-muted-foreground mt-1">{item.help}</span><span className="block text-[10px] text-muted-foreground mt-1">Updated: {date(setup?.verification.checklistTimestamps[item.key])}</span></span></label>)}
        <div className="grid md:grid-cols-2 gap-3"><label className="text-xs font-medium">Meta App Review / Advanced Access status <SelectField label="Meta App Review status" value={setup?.verification.metaApprovalStatus ?? "unknown"} disabled={approvalsBusy} onChange={(value) => void updateApproval("approvalStatus", value)} options={[{ value: "unknown", label: "Unknown / not checked" }, { value: "pending", label: "Waiting for Meta approval" }, { value: "approved", label: "Owner reports approved" }, { value: "rejected", label: "Rejected" }, { value: "not_applicable", label: "Not applicable (role/test app only)" }]} /></label><label className="text-xs font-medium">Business Verification status <SelectField label="Meta Business Verification status" value={setup?.verification.businessVerificationStatus ?? "unknown"} disabled={approvalsBusy} onChange={(value) => void updateApproval("businessVerificationStatus", value)} options={[{ value: "unknown", label: "Unknown / not checked" }, { value: "pending", label: "Waiting for Meta" }, { value: "verified", label: "Owner reports verified" }, { value: "rejected", label: "Rejected" }, { value: "not_required", label: "Not required" }]} /></label></div>
        <p className="text-[10px] text-muted-foreground">Approval selections are owner-reported and audited. Meta App Review and Business Verification are never automated or inferred from OAuth scopes.</p>
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 className="font-semibold text-sm">5. OAuth and sandbox test resources</h3><p className="text-[11px] text-muted-foreground mt-1">OAuth: {data?.oauth.connected ? `provider connected as ${data.oauth.accountName || data.oauth.accountId}` : data?.oauth.reauthorizeRequired ? "reauthorization required" : "not connected"}. Resources are ordinary existing SocialAccount rows.</p></div><Button asChild size="sm" variant="outline"><Link href="/admin/social/accounts">Discover / select Meta resources</Link></Button></div>
        <p className="text-[11px]">Granted scopes from last connection: {data?.oauth.grantedScopes.length ? data.oauth.grantedScopes.join(", ") : "none recorded"}</p>
        <p className="text-[11px]">Requested permissions: {data?.permissionProfile.join(", ")}</p>
        <p className="text-[11px]">ALAMINN governance gate: {data?.governance.status} · OAuth start {data?.governance.approved ? "allowed by local gate" : "blocked pending local approval"}.</p>
        <div className="space-y-2">{connectedResources.length ? connectedResources.map((resource) => <label key={resource.id} className="flex items-start gap-2 rounded border p-2 text-xs"><input type="checkbox" checked={(sandboxIds ?? setup?.verification.testResourceIds ?? []).includes(resource.id)} onChange={(event) => setSandboxIds((previous) => { const current = previous ?? setup?.verification.testResourceIds ?? []; return event.target.checked ? [...new Set([...current, resource.id])] : current.filter((id) => id !== resource.id); })} /><span><strong>{resource.displayName}</strong> · {resource.platform} · {resource.externalId}<span className="block text-muted-foreground">token: {resource.hasEncryptedToken ? "encrypted/readable" : "missing or unreadable"} · capabilities: {resource.capabilities.join(", ") || "none"}</span></span></label>) : <p className="text-xs text-muted-foreground">No connected Page or Instagram resources yet. Connect Meta in the OAuth section, then discover/select in Accounts & publishing.</p>}</div>
        <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={sandboxAttested || Boolean(setup?.verification.sandboxAttestedAt)} onChange={(event) => setSandboxAttested(event.target.checked)} /><span>I confirm the selected resources are isolated Meta test resources with no real public audience or customer account. This is an owner attestation, not provider verification.</span></label>
        <Button type="button" size="sm" variant="outline" disabled={saving || !(sandboxIds ?? setup?.verification.testResourceIds ?? []).length} onClick={() => void markSandboxResources()}>{saving ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}Save sandbox designation</Button>
        <p className="text-[11px] text-muted-foreground">Owner attestation recorded: {date(setup?.verification.sandboxAttestedAt)}. Selected: {(sandboxIds ?? setup?.verification.testResourceIds ?? []).length}. Discovery at {date(setup?.verification.lastDiscovery.at)} ({setup?.verification.lastDiscovery.count ?? 0} resources); selection at {date(setup?.verification.lastSelection.at)}.</p>
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <h3 className="font-semibold text-sm">6. Evidence and current capability status</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <div className="rounded border p-3">OAuth <State value={data?.oauth.connected ? "provider connected" : data?.oauth.reauthorizeRequired ? "failed / reconnect" : "not configured"} /></div>
          <div className="rounded border p-3">Webhook delivery <State value={setup?.evidence.webhookDeliveryVerified ? "live webhook delivery verified" : "not verified"} /><p className="mt-1">{setup?.evidence.webhookProcessedCount ?? 0}/{setup?.evidence.acceptedSignedWebhookCount ?? 0} processed; duplicates {setup?.evidence.webhookDuplicateCount ?? 0}; failed {setup?.evidence.webhookFailureCount ?? 0}</p></div>
          <div className="rounded border p-3">Publishing <State value={setup?.evidence.publishingVerified ? "publishing verified" : "not verified"} /><p className="mt-1">Published provider objects: {setup?.evidence.publishedObjectCount ?? 0}</p></div>
          <div className="rounded border p-3">Test account <State value={setup?.verification.testResourceIds.length ? "owner-designated" : "waiting for owner"} /><p className="mt-1">Designated: {setup?.verification.testResourceIds.length ?? 0}</p></div>
        </div>
        <p className="text-[11px] text-muted-foreground">Last signed webhook event: {date(setup?.evidence.latestWebhookAt)} · last verified publishing timestamp: {date(setup?.evidence.latestPublishedAt)}. Evidence is restricted to owner-designated test resources; no live evidence exists until real events/provider post IDs are recorded.</p>
        <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => void downloadReport()}><Download className="size-4" />Download verification report</Button><Button type="button" variant="outline" onClick={() => void refresh(true)}><RefreshCw className="size-4" />Refresh evidence</Button></div>
        <Notice tone="warning">Publishing verification is not run from this setup wizard. It requires an explicitly owner-approved test, an isolated designated resource and a human-reviewed post. No post will be made automatically.</Notice>
      </section>

      <section className="rounded-lg border bg-muted/30 p-4 space-y-2 text-xs">
        <h3 className="font-semibold">Exact Meta Dashboard actions and completion state</h3>
        <ol className="list-decimal pl-5 space-y-1 text-muted-foreground"><li>Create/select one app; add Facebook Login for Business / Instagram API with Facebook Login.</li><li>Allowlist the copied OAuth callback URL. The first successful OAuth return records callback acceptance.</li><li>Request the displayed scopes and complete App Review / Advanced Access and Business Verification if Meta requires it; only Meta can approve.</li><li>Under Webhooks configure the copied Page and Instagram URLs with the saved verification token. Subscribe Page feed and Instagram comments; install the app on the isolated test Page.</li><li>Meta's Page subscription status can be read-only checked here. Instagram object fields remain a manual Dashboard confirmation. A callback challenge timestamp proves only challenge verification, not event delivery.</li><li>Trigger a permitted test event from the isolated account, then review signed-event persistence and duplicate/failure evidence here. Publishing requires separate explicit test approval.</li></ol>
        <p className="text-[10px] text-muted-foreground">Dashboard navigation/labels can change; follow the current Meta App Dashboard. ALAMINN generates the URLs and displays exact requested fields; it never claims dashboard configuration was completed without API evidence or an explicit owner attestation.</p>
        <a href="https://developers.facebook.com/docs/graph-api/webhooks/getting-started/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline text-blue-700"><ExternalLink className="size-3" />Meta Webhooks setup documentation</a>
      </section>
    </div>
  </Panel>;
}
