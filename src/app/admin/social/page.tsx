"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, EmptyState } from "@/components/admin/page-primitives";
import { WorkspaceFrame } from "@/components/admin/workspace-frame";
import { adminFetch, fmtDate } from "@/components/admin/lib";

type Data = {
  automation: {
    engagementEnabled: boolean;
    publishingEnabled: boolean;
    generationEnabled: boolean;
    version: number;
    changedByName: string | null;
  } | null;
  accounts: {
    id: string;
    platform: string;
    displayName: string;
    status: string;
    automationEnabled: boolean;
    responseMode: string;
    tokenExpiresAt: string | null;
  }[];
  counts: Record<string, number>;
  activity: { id: string; action: string; createdAt: string }[];
};

function SocialBody() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    adminFetch<Data>("/api/v1/admin/social")
      .then((e) => {
        if (!cancelled) setD(e.data);
      })
      .catch((e) => {
        if (!cancelled) setErr(String(e.message || e));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (err) return <ErrorState message={err} />;
  if (!d) return <p className="text-sm text-muted-foreground">Loading connected accounts…</p>;

  // The frame already shows approvals, scheduled posts and failed publishes;
  // these are the engagement numbers that only this page reads.
  const cards = [
    ["Unanswered conversations", d.counts.unanswered, "Conversations marked unread."],
    ["Failed message deliveries", d.counts.publishingFailures, "Messages whose delivery failed."],
    ["Auto replies sent", d.counts.autoSent, "Reply decisions the agent sent on its own."],
    ["Escalations", d.counts.escalated, "Reply decisions handed to a person."],
  ] as const;

  return (
    <div className="min-w-0 space-y-6">
      <Card className="min-w-0">
        <CardContent className="flex flex-wrap gap-6 pt-6 text-sm">
          <span>
            Auto-reply:{" "}
            <Badge variant={d.automation?.engagementEnabled ? "default" : "destructive"}>
              {d.automation?.engagementEnabled ? "ON" : "OFF"}
            </Badge>
          </span>
          <span>
            Publishing:{" "}
            <Badge variant={d.automation?.publishingEnabled ? "default" : "secondary"}>
              {d.automation?.publishingEnabled ? "ON" : "OFF"}
            </Badge>
          </span>
          <span>
            Content generation:{" "}
            <Badge variant="outline">{d.automation?.generationEnabled ? "ON" : "OFF"}</Badge>
          </span>
          <span className="text-muted-foreground">
            Switch v{d.automation?.version ?? "—"}
            {d.automation?.changedByName ? ` · last changed by ${d.automation.changedByName}` : ""}. OFF blocks
            automated sends only — manual replies always work. Delivered messages cannot be recalled.
          </span>
        </CardContent>
      </Card>

      <section aria-labelledby="social-engagement">
        <h2 id="social-engagement" className="type-subsection mb-3">
          Engagement and delivery
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {cards.map(([label, value, hint]) => (
            <div key={label} className="min-w-0 rounded-xl border bg-card p-4">
              <p className="type-label min-h-[2lh] text-muted-foreground">{label}</p>
              <p className="type-kpi mt-2">{value ?? 0}</p>
              <p className="mt-1 min-h-[2lh] text-xs leading-4 text-muted-foreground">{hint}</p>
            </div>
          ))}
        </div>
      </section>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="type-card-title">Connected accounts</CardTitle>
        </CardHeader>
        <CardContent>
          {d.accounts.length === 0 ? (
            <EmptyState message="No accounts connected yet. Add one under Connected Accounts — Facebook Pages, WhatsApp Business numbers, Instagram professional accounts." />
          ) : (
            d.accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm">
                <span className="min-w-0">
                  {a.displayName} <Badge variant="outline">{a.platform}</Badge>
                </span>
                <span className="text-muted-foreground">
                  {a.status} · auto {a.automationEnabled ? "on" : "off"} · {a.responseMode}
                  {a.tokenExpiresAt ? ` · token exp ${fmtDate(a.tokenExpiresAt)}` : ""}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SocialOverview() {
  return (
    <WorkspaceFrame id="social">
      <SocialBody />
    </WorkspaceFrame>
  );
}
