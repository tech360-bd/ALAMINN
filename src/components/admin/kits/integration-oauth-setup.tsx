"use client";

import { useState } from "react";
import { CheckCircle2, Copy, ExternalLink, Loader2, LockKeyhole, PlugZap, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel, Notice, StatusBadge, errorMessage, useKitResource } from "./shared";

interface OAuthProvider {
  id: string;
  name: string;
  configured: boolean;
  callbackUrl: string;
  scopes: string[];
  oneTimeManualSteps: string[];
  note: string;
  governance: { approved: boolean; approvalStatus: string; lifecycleState: string };
  connection: {
    connected: boolean;
    reauthorizeRequired: boolean;
    accountId: string | null;
    accountName: string | null;
    email: string | null;
    expiresAt: string | null;
    connectedAt: string | null;
    grantedScopes: string[];
  } | null;
}
interface OAuthPayload { providers: OAuthProvider[] }

export default function IntegrationOAuthSetup() {
  const { data, error, loading, refresh } = useKitResource<OAuthPayload>("/api/v1/admin/integrations/oauth");
  const [busy, setBusy] = useState<string | null>(null);

  async function connect(provider: OAuthProvider) {
    setBusy(provider.id);
    try {
      const response = await fetch("/api/v1/admin/integrations/oauth/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.data?.authorizationUrl) throw new Error(result.message || "OAuth setup could not start.");
      window.location.assign(result.data.authorizationUrl);
    } catch (cause) {
      toast.error(errorMessage(cause));
      setBusy(null);
    }
  }

  async function disconnect(provider: OAuthProvider) {
    setBusy(provider.id);
    try {
      const response = await fetch(`/api/v1/admin/integrations/oauth/${provider.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Could not disconnect.");
      toast.success(result.message);
      await refresh(true);
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function copyCallback(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Callback URL copied.");
    } catch {
      toast.error("Clipboard access is unavailable. Select and copy the callback URL manually.");
    }
  }

  return <Panel title="One-click OAuth account setup" description="Connect individual accounts through the provider’s consent screen. ALAMINN generates the callback URL and handles OAuth state, PKCE where supported, token exchange, encrypted storage and account identity verification.">
    <div className="p-4 space-y-4">
      <Notice tone="warning"><strong>One-time provider app setup is still required.</strong> Provider rules do not let this app create or verify its own developer application, client credentials or every redirect registration. Do that once per provider app; after that, account owners use OAuth consent instead of entering per-account API keys. Google and LinkedIn remain identity-only. Meta requests the Page and linked Instagram permissions listed below; use of each capability remains subject to granted scopes, Page tasks, Meta App Review/Advanced Access, and webhook dashboard configuration.</Notice>
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !data && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading OAuth setup status…</div>}
      <div className="grid xl:grid-cols-3 gap-4">
        {(data?.providers ?? []).map((provider) => {
          const connected = provider.connection?.connected;
          return <article key={provider.id} className="rounded-lg border p-4 space-y-3 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div><h3 className="font-semibold text-sm">{provider.name}</h3><p className="text-[11px] text-muted-foreground mt-1">{connected ? `Connected account: ${provider.connection?.accountName || provider.connection?.email || provider.connection?.accountId}` : provider.connection?.reauthorizeRequired ? "Consent expired; reconnect required." : "Not connected"}</p></div>
              {connected ? <StatusBadge status="connected" /> : provider.connection?.reauthorizeRequired ? <StatusBadge status="expired" /> : <StatusBadge status={provider.configured && provider.governance.approved ? "pending" : provider.configured ? "review-required" : "not-configured"} />}
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">{provider.note}</p>
            <div><p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Requested scopes</p><div className="flex flex-wrap gap-1 mt-1">{provider.scopes.map((scope) => <code key={scope} className="rounded bg-muted px-1.5 py-0.5 text-[10px] break-all">{scope}</code>)}</div></div>
            <div><p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Callback URL</p><div className="flex items-center gap-2 mt-1"><code className="text-[10px] break-all min-w-0">{provider.callbackUrl}</code><Button size="icon" variant="ghost" aria-label={`Copy ${provider.name} callback URL`} onClick={() => void copyCallback(provider.callbackUrl)}><Copy className="size-3.5" /></Button></div></div>
            <details className="text-[11px]"><summary className="cursor-pointer font-medium">One-time manual provider steps</summary><ol className="list-decimal pl-4 mt-2 space-y-1 text-muted-foreground">{provider.oneTimeManualSteps.map((step) => <li key={step}>{step}</li>)}</ol></details>
            <div className="flex gap-2 pt-1">
              <Button size="sm" className="flex-1" disabled={!provider.configured || !provider.governance.approved || busy === provider.id} onClick={() => void connect(provider)}>
                {busy === provider.id ? <Loader2 className="size-3.5 animate-spin" /> : connected ? <CheckCircle2 className="size-3.5" /> : <PlugZap className="size-3.5" />}
                {connected ? "Reconnect" : provider.connection?.reauthorizeRequired ? "Reauthorize" : provider.configured ? "Connect account" : "App not configured"}
              </Button>
              {(connected || provider.connection?.reauthorizeRequired) && <Button size="sm" variant="outline" aria-label={`Remove ${provider.name} local connection`} disabled={busy === provider.id} onClick={() => void disconnect(provider)}><Unplug className="size-3.5" />Disconnect</Button>}
            </div>
            {!provider.configured && <p className="text-[10px] text-amber-700 dark:text-amber-300 flex gap-1"><LockKeyhole className="size-3 shrink-0" />Server-side OAuth client credentials are not configured. No client secret is sent to the browser.</p>}
            {provider.configured && !provider.governance.approved && <p className="text-[10px] text-amber-700 dark:text-amber-300">Service Review approval required ({provider.governance.approvalStatus}). Review this provider at <a className="underline" href="/admin/service-reviews">Service Review</a> before OAuth can start.</p>}
            {connected && provider.connection?.expiresAt && <p className="text-[10px] text-muted-foreground">Access token expiry: {new Date(provider.connection.expiresAt).toLocaleString()}</p>}
          </article>;
        })}
      </div>
      <p className="text-[10px] text-muted-foreground flex items-center gap-1"><ExternalLink className="size-3" />Disconnect removes ALAMINN’s encrypted local OAuth identity token. It does not necessarily revoke the provider-side grant; use provider account security settings when remote revocation is needed. Meta Page/Instagram Social Accounts use separate encrypted credentials and remain connected until explicitly disconnected in Accounts & publishing.</p>
    </div>
  </Panel>;
}
