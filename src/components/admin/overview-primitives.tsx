"use client";

/**
 * Presentational pieces shared by the Executive Overview and the workspace
 * pages: the status badge, the value formatter and the tone colour. Both
 * surfaces read the same counters, so they must label them the same way.
 */
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Lock,
  Unplug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { OverviewMetric, OverviewStatus } from "@/lib/command-center/overview-types";
import { attentionTone } from "@/lib/command-center/overview-types";

export const STATUS_META: Record<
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

export function StatusBadge({ status, className }: { status: OverviewStatus; className?: string }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <Badge variant={meta.badge} className={cn("shrink-0 gap-1 text-[11px]", className)}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {meta.label}
    </Badge>
  );
}

export function formatMetric(metric: OverviewMetric): string {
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

/**
 * Colour of a metric's value. A zero is never coloured: "0 failed" is not a
 * fault, and a number that needs a person only stands out when it is non-zero
 * (or is a fault reported as text).
 */
export function metricToneClass(metric: OverviewMetric): string {
  if (metric.value === null) return "text-muted-foreground";
  const tone = attentionTone(metric);
  if (tone === "attention") return "text-destructive";
  if (tone === "action") return "text-orange-600 dark:text-orange-400";
  return "text-foreground";
}
