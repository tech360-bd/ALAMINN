"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Clock,
  Lock,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/admin/page-primitives";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { WORKSPACE_BY_ID } from "@/components/admin/workspaces";
import type {
  ExecutiveOverview,
  OverviewMetric,
  OverviewStatus,
  OverviewWorkspace,
} from "@/lib/command-center/overview-types";

type DashboardData = {
  auditLogs: {
    id: string;
    action: string;
    resource: string | null;
    actorName: string;
    createdAt: string;
  }[];
  analytics: {
    totalEvents: number;
    windowDays: number;
    topEventTypes: { eventName: string; count: number }[];
  };
};

const STATUS_META: Record<
  OverviewStatus,
  { label: string; badge: "default" | "secondary" | "destructive" | "outline"; icon: typeof Activity }
> = {
  ok: { label: "Clear", badge: "secondary", icon: CheckCircle2 },
  attention: { label: "Needs attention", badge: "destructive", icon: AlertTriangle },
  empty: { label: "No records", badge: "outline", icon: CircleDashed },
  not_configured: { label: "Not configured", badge: "outline", icon: Unplug },
  unverified: { label: "Not verified", badge: "outline", icon: CircleDashed },
  restricted: { label: "Restricted", badge: "outline", icon: Lock },
  unavailable: { label: "Unavailable", badge: "destructive", icon: AlertTriangle },
};

function formatMetric(metric: OverviewMetric): string {
  if (metric.value === null) return "—";
  if (metric.format === "text") return String(metric.value);
  if (typeof metric.value !== "number") return String(metric.value);
  if (metric.format === "currency") {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: metric.currency ?? "USD",
        maximumFractionDigits: 0,
      }).format(metric.value);
    } catch {
      return `${metric.value.toLocaleString()} ${metric.currency ?? ""}`.trim();
    }
  }
  return metric.value.toLocaleString();
}

function metricToneClass(metric: OverviewMetric): string {
  if (metric.value === null) return "text-muted-foreground";
  if (metric.tone === "attention") return "text-destructive";
  if (metric.tone === "action") return "text-orange-600 dark:text-orange-400";
  return "text-foreground";
}

export default function AdminDashboardPage() {
  const [overview, setOverview] = useState<ExecutiveOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [activity, setActivity] = useState<DashboardData | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);

  // Fetchers return data or throw; the loaders below own the state.
  const fetchOverview = () => adminFetch<ExecutiveOverview>("/api/v1/admin/executive-overview");
  const fetchActivity = () => adminFetch<DashboardData>("/api/v1/admin/dashboard");
  const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      setOverview((await fetchOverview()).data);
    } catch (e) {
      setOverview(null);
      setOverviewError(message(e, "The overview could not be loaded."));
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    setActivityError(null);
    try {
      setActivity((await fetchActivity()).data);
    } catch (e) {
      setActivity(null);
      setActivityError(message(e, "Recent activity could not be loaded."));
    } finally {
      setActivityLoading(false);
    }
  }, []);

  // First load: state is only written after the requests settle.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [overviewResult, activityResult] = await Promise.allSettled([
        fetchOverview(),
        fetchActivity(),
      ]);
      if (cancelled) return;
      if (overviewResult.status === "fulfilled") {
        setOverview(overviewResult.value.data);
        setOverviewError(null);
      } else {
        setOverview(null);
        setOverviewError(message(overviewResult.reason, "The overview could not be loaded."));
      }
      setOverviewLoading(false);
      if (activityResult.status === "fulfilled") {
        setActivity(activityResult.value.data);
        setActivityError(null);
      } else {
        setActivity(null);
        setActivityError(message(activityResult.reason, "Recent activity could not be loaded."));
      }
      setActivityLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = () => {
    void loadOverview();
    void loadActivity();
  };

  const busy = overviewLoading || activityLoading;

  return (
    <div>
      <PageHeader
        title="Executive Overview"
        subtitle="Live counters from every workspace, and what is waiting for a decision."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {overview ? `Updated ${fmtDate(overview.generatedAt)}` : "Not loaded"}
            </span>
            <Button variant="outline" size="sm" onClick={refresh} disabled={busy}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/" target="_blank" rel="noreferrer">
                Public site
                <ArrowUpRight className="h-3.5 w-3.5 ml-1" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        }
      />

      {/* Attention */}
      <section aria-labelledby="attention-title" className="mb-8">
        <h2 id="attention-title" className="mb-3 text-lg font-semibold">
          Needs a decision or a fix
        </h2>
        {overviewLoading && !overview ? (
          <Skeleton className="h-24 w-full" />
        ) : overviewError ? (
          <Card className="min-w-0 border-destructive/30 bg-destructive/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
              <span className="text-destructive">{overviewError}</span>
              <Button variant="outline" size="sm" onClick={() => void loadOverview()}>
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : overview && overview.attention.length === 0 ? (
          <Card className="min-w-0">
            <CardContent className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Nothing is waiting for a decision or a fix in the workspaces you can see.
            </CardContent>
          </Card>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {overview?.attention.map((item) => {
              const workspace = WORKSPACE_BY_ID[item.workspaceId];
              return (
                <li key={`${item.workspaceId}-${item.label}`}>
                  <Link
                    href={item.href}
                    className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <Card className="min-w-0 h-full transition-colors group-hover:border-ink-300 dark:group-hover:border-white/20">
                      <CardContent className="flex items-start gap-3 p-4">
                        <span
                          className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            item.tone === "attention"
                              ? "bg-destructive/10 text-destructive"
                              : "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                          }`}
                          aria-hidden="true"
                        >
                          {item.tone === "attention" ? (
                            <AlertTriangle className="h-4 w-4" />
                          ) : (
                            <Clock className="h-4 w-4" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">
                            {item.label}
                            <span className="ml-1.5 font-semibold tabular-nums">· {item.count}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {workspace.letter} · {workspace.label}
                          </span>
                        </span>
                      </CardContent>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Workspaces */}
      <section aria-labelledby="workspaces-title" className="mb-8">
        <h2 id="workspaces-title" className="mb-3 text-lg font-semibold">
          Workspaces
        </h2>
        {overviewLoading && !overview ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-56" />
            ))}
          </div>
        ) : overviewError ? (
          <Card className="min-w-0 border-destructive/30 bg-destructive/5">
            <CardContent className="p-5 text-sm text-destructive">
              Workspace counters are unavailable. {overviewError}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {overview?.workspaces.map((workspace) => (
              <WorkspaceCard key={workspace.id} workspace={workspace} />
            ))}
          </div>
        )}
      </section>

      {/* Activity */}
      <section aria-labelledby="activity-title" className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle id="activity-title" className="text-lg">
              Recent activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            {activityLoading && !activity ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : activityError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span className="text-destructive">{activityError}</span>
                <Button variant="outline" size="sm" onClick={() => void loadActivity()}>
                  Retry
                </Button>
              </div>
            ) : activity?.auditLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No audit entries yet.</p>
            ) : (
              <ul className="max-h-96 space-y-3 overflow-y-auto pr-2 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30">
                {activity?.auditLogs.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 text-sm">
                    <Badge variant="secondary" className="text-xs font-mono shrink-0">
                      {entry.action}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="truncate">
                        {entry.actorName} ·{" "}
                        <span className="text-muted-foreground">{entry.resource || "—"}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">{fmtDate(entry.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Top events (7 days)</CardTitle>
          </CardHeader>
          <CardContent>
            {activityLoading && !activity ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : activityError ? (
              <p className="text-sm text-destructive">Event counts are unavailable.</p>
            ) : activity?.analytics.topEventTypes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No events recorded.</p>
            ) : (
              <ul className="space-y-2">
                {activity?.analytics.topEventTypes.map((event) => {
                  const max = activity.analytics.topEventTypes[0]?.count ?? 1;
                  const pct = Math.max(4, Math.round((event.count / max) * 100));
                  return (
                    <li key={event.eventName} className="text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs text-muted-foreground">
                          {event.eventName}
                        </span>
                        <span className="font-semibold tabular-nums">{event.count}</span>
                      </div>
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function WorkspaceCard({ workspace }: { workspace: OverviewWorkspace }) {
  const meta = WORKSPACE_BY_ID[workspace.id];
  const status = STATUS_META[workspace.status];
  const Icon = meta.icon;
  const StatusIcon = status.icon;
  const headingId = `workspace-${workspace.id}`;

  return (
    <Card className="flex h-full min-w-0 flex-col">
      <CardHeader className="min-w-0 pb-3">
        {/* minmax(0,1fr) lets the title truncate instead of widening the card. */}
        <CardTitle className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 text-base">
          <Link
            href={meta.href}
            id={headingId}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          >
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              aria-hidden="true"
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="block min-w-0 flex-1 leading-snug group-hover:underline">
              <span className="font-mono text-xs text-muted-foreground">{meta.letter}</span>{" "}
              {meta.label}
            </span>
          </Link>
          <Badge variant={status.badge} className="shrink-0 gap-1 text-[11px]">
            <StatusIcon className="h-3 w-3" aria-hidden="true" />
            {status.label}
          </Badge>
        </CardTitle>
        <p className="text-xs text-muted-foreground">{workspace.note}</p>
      </CardHeader>
      <CardContent className="min-w-0 flex-1">
        {workspace.status === "restricted" ? (
          <p className="text-sm text-muted-foreground">
            Ask an administrator for access if you need this workspace.
          </p>
        ) : workspace.status === "unavailable" ? (
          <p className="text-sm text-muted-foreground">
            The counters could not be read. Use Refresh to try again.
          </p>
        ) : (
          <dl className="space-y-1.5">
            {workspace.metrics.map((metric) => {
              const value = formatMetric(metric);
              const body = (
                <>
                  <dt className="min-w-0 truncate text-sm text-muted-foreground" title={metric.hint}>
                    {metric.label}
                  </dt>
                  <dd
                    className={`shrink-0 text-sm font-semibold tabular-nums ${metricToneClass(metric)}`}
                    title={metric.value === null ? "Unavailable" : metric.hint}
                  >
                    {value}
                    {metric.value === null && <span className="sr-only"> unavailable</span>}
                  </dd>
                </>
              );
              return (
                <div key={metric.key} className="flex items-baseline justify-between gap-3">
                  {metric.href ? (
                    <Link
                      href={metric.href}
                      className="group flex min-w-0 flex-1 items-baseline justify-between gap-3 rounded-md px-1 -mx-1 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                    >
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </div>
              );
            })}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
