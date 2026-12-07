/**
 * Types shared by the Executive Overview API and its client.
 * No server imports: this file is safe to import from client components.
 */
import type { WorkspaceId } from "@/components/admin/workspaces";

export type OverviewStatus =
  /** Nothing needs attention. */
  | "ok"
  /** At least one counter reports a failure, an expiry or a decision that is waiting. */
  | "attention"
  /** The workspace is reachable but has no records yet. */
  | "empty"
  /** The workspace has no provider or account behind it. */
  | "not_configured"
  /**
   * A provider is available to the router, but nothing records a verified
   * connection, a successful test or a delivery. Not the same as operational.
   */
  | "unverified"
  /** The caller's role does not grant access to any of this workspace's data. */
  | "restricted"
  /** Every counter failed to load. */
  | "unavailable";

export type OverviewTone =
  | "neutral"
  /** A non-zero value is a positive signal. */
  | "good"
  /** A non-zero value is waiting for a person to decide or act. */
  | "action"
  /** A non-zero value is a failure, an expiry or another fault. */
  | "attention";

export interface OverviewMetric {
  key: string;
  label: string;
  /** null = the counter could not be read; it is never replaced by a guess. */
  value: number | string | null;
  format: "count" | "currency" | "text";
  currency?: string;
  tone: OverviewTone;
  /** One line explaining what the number counts. */
  hint?: string;
  /** The page that owns this number. */
  href?: string;
}

export interface OverviewWorkspace {
  id: WorkspaceId;
  status: OverviewStatus;
  /** One sentence that states the status in plain words. */
  note: string;
  metrics: OverviewMetric[];
}

export interface OverviewAttentionItem {
  workspaceId: WorkspaceId;
  label: string;
  count: number;
  href: string;
  tone: "action" | "attention";
}

export interface ExecutiveOverview {
  generatedAt: string;
  workspaces: OverviewWorkspace[];
  attention: OverviewAttentionItem[];
}

/** Answer of GET /api/v1/admin/executive-overview?workspace=<id>. */
export interface WorkspaceOverviewPayload {
  generatedAt: string;
  workspace: OverviewWorkspace;
}

function isNonZero(value: number | string | null): boolean {
  if (typeof value === "number") return value > 0;
  if (typeof value === "string") return value !== "" && value !== "0" && value !== "off";
  return false;
}

/** Text values that describe a fault even though they are not numbers. */
const FAULT_TEXT = new Set([
  "down",
  "degraded",
  "stale",
  "missing",
  "invalid",
  "artifact_missing",
  "artifact_changed",
]);
/** Text values that mean "not verified" rather than "failed". */
const UNVERIFIED_TEXT = new Set(["unknown"]);

/**
 * Whether a metric is something a person has to look at, and how urgent it is.
 * A fault reported as text on a neutral metric (recorded health "down", a
 * stale backup) counts as a fault, not as a pending decision.
 */
export function attentionTone(metric: OverviewMetric): "attention" | "action" | null {
  if (metric.value === null) return null;
  if (metric.format === "text" && typeof metric.value === "string") {
    if (FAULT_TEXT.has(metric.value)) return "attention";
    if (UNVERIFIED_TEXT.has(metric.value)) return "action";
  }
  if (metric.tone === "attention" || metric.tone === "action") {
    return isNonZero(metric.value) ? metric.tone : null;
  }
  return null;
}
