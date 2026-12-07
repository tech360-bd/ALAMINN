"use client";

/**
 * Workspace frame — the shared top of every workspace page (B–O).
 *
 * It owns the page's h1 (the workspace label from the registry), its status
 * and its live counters. The counters are the same database-backed numbers
 * the Executive Overview shows, read through
 * GET /api/v1/admin/executive-overview?workspace=<id>, so a page never
 * invents a figure and a role never sees a number it could not open.
 *
 * The page body is passed as children and keeps its own tools; its heading
 * is an h2 (PageHeader as="h2" / KitHeading level="h2").
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { WORKSPACE_BY_ID, type WorkspaceId } from "@/components/admin/workspaces";
import { StatusBadge, formatMetric, metricToneClass } from "@/components/admin/overview-primitives";
import type {
  OverviewMetric,
  OverviewWorkspace,
  WorkspaceOverviewPayload,
} from "@/lib/command-center/overview-types";

export function WorkspaceFrame({
  id,
  children,
}: {
  id: WorkspaceId;
  children: React.ReactNode;
}) {
  const workspace = WORKSPACE_BY_ID[id];
  const [data, setData] = useState<OverviewWorkspace | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchWorkspace = useCallback(
    () => adminFetch<WorkspaceOverviewPayload>(`/api/v1/admin/executive-overview?workspace=${id}`),
    [id]
  );
  const message = (e: unknown) => (e instanceof Error ? e.message : "The counters could not be loaded.");

  // Refresh button: state is written in an event handler, before the request.
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchWorkspace();
      setData(result.data.workspace);
      setGeneratedAt(result.data.generatedAt);
    } catch (e) {
      setData(null);
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspace]);

  // First load: state is only written after the request settles.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchWorkspace();
        if (cancelled) return;
        setData(result.data.workspace);
        setGeneratedAt(result.data.generatedAt);
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setData(null);
        setError(message(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchWorkspace]);

  const countersId = `${id}-counters`;

  return (
    <div className="min-w-0 space-y-8">
      <header className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {workspace.letter}
          </span>
          {data && <StatusBadge status={data.status} />}
          <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            <span aria-live="polite">
              {generatedAt ? `Updated ${fmtDate(generatedAt)}` : loading ? "Loading counters…" : null}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => void reload()}
              disabled={loading}
              aria-label="Refresh counters"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden="true" />
            </Button>
          </span>
        </div>
        <h1 className="type-page-title mt-2">{workspace.label}</h1>
        <p className="type-secondary mt-1 text-muted-foreground">{workspace.summary}</p>
        {data && <p className="type-secondary mt-1">{data.note}</p>}

        {workspace.links.length > 0 && (
          <nav aria-label={`${workspace.label} pages`} className="mt-4 flex flex-wrap gap-2">
            {workspace.links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              >
                {link.label}
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ))}
          </nav>
        )}
      </header>

      <section aria-labelledby={countersId} className="min-w-0">
        <h2 id={countersId} className="type-meta mb-2 uppercase text-muted-foreground">
          Live counters
        </h2>
        {loading && !data ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-destructive" role="alert">
              The counters are unavailable. {error}
            </span>
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              Retry
            </Button>
          </div>
        ) : data && data.status === "restricted" ? (
          <p className="text-sm text-muted-foreground">
            Your role does not grant access to this workspace&apos;s counters.
          </p>
        ) : data ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {data.metrics.map((metric) => (
              <MetricCard key={metric.key} metric={metric} hubHref={workspace.href} />
            ))}
          </div>
        ) : null}
      </section>

      {children}
    </div>
  );
}

function MetricCard({ metric, hubHref }: { metric: OverviewMetric; hubHref: string }) {
  const value = formatMetric(metric);
  const body = (
    // Two label lines and two hint lines are reserved so the values line up
    // across a row of cards.
    <dl className="min-w-0">
      <dt className="type-label min-h-[2lh] text-muted-foreground">{metric.label}</dt>
      <dd
        className={cn(
          "mt-2 break-words",
          metric.format === "text" ? "text-lg font-semibold leading-snug" : "type-kpi",
          metricToneClass(metric)
        )}
      >
        {value}
        {metric.value === null && <span className="sr-only"> unavailable</span>}
      </dd>
      {metric.hint && (
        <p className="mt-1 line-clamp-2 min-h-[2lh] text-xs leading-4 text-muted-foreground">{metric.hint}</p>
      )}
    </dl>
  );
  const card = "min-w-0 rounded-xl border bg-card p-4";
  // A counter that lives on another page is a link; one that lives here is not.
  if (metric.href && metric.href !== hubHref) {
    return (
      <Link
        href={metric.href}
        title={metric.hint}
        className={cn(
          card,
          "group block transition-colors hover:border-ink-300 dark:hover:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
        )}
      >
        {body}
      </Link>
    );
  }
  return (
    <div className={card} title={metric.hint}>
      {body}
    </div>
  );
}
