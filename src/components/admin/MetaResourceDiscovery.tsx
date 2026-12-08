"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/admin/kits/shared";

type Resource = {
  socialAccountId: string;
  platform: "facebook" | "instagram";
  externalId: string;
  displayName: string;
  username: string | null;
  status: string;
  capabilities: string[];
  permissions: string[];
  tasks: string[];
  webhookVerified: boolean;
  lastHealthAt: string | null;
  healthError: string | null;
};

function key(resource: Resource) { return `${resource.platform}:${resource.externalId}`; }

export default function MetaResourceDiscovery() {
  const [resources, setResources] = useState<Resource[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [hasDiscovered, setHasDiscovered] = useState(false);

  async function discover() {
    setBusy(true);
    try {
      const result = await adminFetch<{ resources: Resource[] }>("/api/v1/admin/social/meta");
      setResources(result.data.resources);
      setSelected([]);
      setHasDiscovered(true);
      toast.success(`Found ${result.data.resources.length} authorized Meta resource${result.data.resources.length === 1 ? "" : "s"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Meta discovery failed.");
    } finally { setBusy(false); }
  }

  async function retryWebhook(resource: Resource) {
    setBusy(true);
    try {
      await adminFetch(`/api/v1/admin/social/meta/${encodeURIComponent(resource.socialAccountId)}/webhook`, { method: "POST", body: "{}" });
      setResources((previous) => previous.map((item) => key(item) === key(resource) ? { ...item, webhookVerified: true, healthError: null } : item));
      toast.success(`${resource.displayName}: webhook subscription verified.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Webhook retry failed.";
      setResources((previous) => previous.map((item) => key(item) === key(resource) ? { ...item, webhookVerified: false, healthError: message } : item));
      toast.error(`${message} Check Meta Webhooks app setup and granted permissions, then retry.`);
    } finally { setBusy(false); }
  }

  async function connect() {
    const choices = resources.filter((resource) => selected.includes(key(resource)));
    if (!choices.length) return;
    setBusy(true);
    try {
      const result = await adminFetch<{ resources: Array<{ displayName: string; connected: boolean; error: string | null; webhookVerified: boolean }> }>("/api/v1/admin/social/meta", {
        method: "POST", body: JSON.stringify({ resources: choices.map(({ platform, externalId, status }) => ({ platform, externalId, replaceConnected: status === "connected" })) }),
      });
      const connectedCount = result.data.resources.filter((resource) => resource.connected).length;
      const failed = result.data.resources.filter((resource) => !resource.connected);
      const subscriptionsReady = result.data.resources.filter((resource) => resource.connected && resource.webhookVerified).length;
      if (failed.length) toast.error(`${connectedCount} connected; ${failed.length} failed. ${failed[0]?.error || "Review Meta permissions and retry."}`);
      else toast.success(`${connectedCount} selected account${connectedCount === 1 ? "" : "s"} connected. ${subscriptionsReady} resource webhook subscription${subscriptionsReady === 1 ? "" : "s"} reconciled; delivery is not live-verified.`);
      setSelected([]);
      await discover();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Selected Meta resources could not be connected.");
    } finally { setBusy(false); }
  }

  return <Card className="mb-6">
    <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
      <div><CardTitle>Discover Facebook Pages & Instagram accounts</CardTitle><p className="text-sm text-muted-foreground mt-1">Uses the existing Meta OAuth consent and Social Command Center. No resources are stored until you select and connect them.</p></div>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void discover()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{hasDiscovered ? "Refresh discovery" : "Discover resources"}</Button>
    </CardHeader>
    <CardContent className="space-y-4">
      <p className="text-xs text-muted-foreground">First connect or reauthorize the Meta identity in <Link className="underline font-medium" href="/admin/integrations">Integration Hub</Link>, then return here to discover and select Page resources.</p>
      <Notice tone="warning"><strong>Meta API-connected: not live-verified.</strong> Facebook Login scopes must be granted and approved for your app. Only Pages accessible to this Meta user and linked Professional Instagram accounts are listed. Personal profiles and Groups are not publishing destinations. Selected accounts remain approval-gated; publishing is available only where the displayed granted permissions and Page tasks support it.</Notice>
      {hasDiscovered && resources.length === 0 && <p className="text-sm text-muted-foreground">No accessible Pages or eligible linked Instagram Professional accounts were returned. Check the consented account, app permissions, and Instagram-to-Page link.</p>}
      {resources.map((resource) => {
        const connected = resource.status === "connected";
        const alreadySelected = selected.includes(key(resource));
        return <div key={key(resource)} className={`block rounded-lg border p-3 ${connected ? "bg-muted/30" : "hover:bg-muted/30"}`}>
          <div className="flex flex-wrap items-start gap-3">
            <input aria-label={`Select ${resource.displayName}`} type="checkbox" className="mt-1" disabled={busy} checked={alreadySelected} onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, key(resource)] : previous.filter((item) => item !== key(resource)))} />
            <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-2 items-center"><strong className="text-sm">{resource.displayName}</strong><Badge variant="outline" className="capitalize">{resource.platform === "instagram" ? "Instagram Professional" : "Facebook Page"}</Badge><Badge>{connected ? (alreadySelected ? "connected — explicit token renewal" : "connected — preserved") : resource.status === "pending" ? "previously discovered" : resource.status === "disconnected" ? "disconnected — reconnect requires selection" : "available"}</Badge></div>
              <p className="text-[11px] text-muted-foreground mt-1">ID: {resource.externalId}{resource.username ? ` · @${resource.username}` : ""} · Page tasks: {resource.tasks.length ? resource.tasks.join(", ") : "none returned"}</p>
              <p className="text-[11px] mt-2"><span className="font-medium">Granted permissions: </span>{resource.permissions.length ? resource.permissions.join(", ") : "not recorded for this existing connection"}</p>
              <p className="text-[11px] mt-1"><span className="font-medium">Detected capabilities: </span>{resource.capabilities.length ? resource.capabilities.join(", ") : "none; connection will not be eligible for scheduler publishing"}</p>
              <p className="text-[11px] text-muted-foreground mt-1">Webhook resource subscription: {resource.webhookVerified ? "reconciled (delivery not tested)" : "not reconciled / requires setup"}{resource.healthError ? ` · ${resource.healthError}` : ""}</p>
              {connected && !resource.webhookVerified && resource.capabilities.includes("webhooks") && <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy} onClick={(event) => { event.preventDefault(); void retryWebhook(resource); }}>Retry webhook setup</Button>}
            </div>
          </div>
        </div>;
      })}
      {hasDiscovered && resources.some((resource) => selected.includes(key(resource))) && <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-xs text-muted-foreground flex items-center gap-1"><ShieldCheck className="size-4" />Only checked resources change. Checking a connected resource explicitly renews its token; unchecked connected credentials stay untouched.</p>
        <Button type="button" disabled={busy || !selected.length} onClick={() => void connect()}>{busy && <Loader2 className="size-4 animate-spin" />}Connect {selected.length} selected</Button>
      </div>}
      <p className="text-[10px] text-muted-foreground">Status labels: Implemented (mocked code paths) · Meta API-connected only after approved credentials and consent · Live-verified: no provider credentials or live verification have been performed in this environment.</p>
    </CardContent>
  </Card>;
}
