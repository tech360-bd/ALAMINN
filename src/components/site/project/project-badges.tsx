import { cn } from "@/lib/utils";
import {
  LINE_TAG_LABEL,
  PROJECT_STATUS_NOTE,
  statusLabel,
  type LineTag,
} from "@/lib/projects/content";

/**
 * The two kinds of status a case study shows.
 *
 * `ProjectStatusBadge` is the project's own status, set in the admin
 * console. `StageTag` marks one line of a list — a module, a workflow or a
 * roadmap item — as implemented, tested, in testing, planned or
 * experimental, so a reader can tell what exists from what is intended.
 */

const STATUS_TONE: Record<string, string> = {
  planned: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200",
  "in-testing": "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700/40 dark:bg-amber-900/30 dark:text-amber-200",
  connected: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-700/40 dark:bg-blue-900/30 dark:text-blue-200",
  active: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/40 dark:bg-emerald-900/30 dark:text-emerald-200",
  "on-hold": "border-ink-200 bg-ink-100 text-ink-600 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-300",
};

const DOT_TONE: Record<string, string> = {
  planned: "bg-slate-400",
  "in-testing": "bg-amber-500",
  connected: "bg-blue-500",
  active: "bg-emerald-500",
  "on-hold": "bg-ink-400",
};

export function ProjectStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider",
        STATUS_TONE[status] ?? STATUS_TONE.planned,
        className,
      )}
      title={PROJECT_STATUS_NOTE[status]}
    >
      <span
        className={cn("h-1.5 w-1.5 rounded-full", DOT_TONE[status] ?? DOT_TONE.planned)}
        aria-hidden="true"
      />
      {statusLabel(status)}
    </span>
  );
}

const TAG_TONE: Record<LineTag, string> = {
  implemented: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/40 dark:bg-emerald-900/30 dark:text-emerald-200",
  tested: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-700/40 dark:bg-blue-900/30 dark:text-blue-200",
  "in-testing": "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700/40 dark:bg-amber-900/30 dark:text-amber-200",
  planned: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200",
  experimental: "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-700/40 dark:bg-purple-900/30 dark:text-purple-200",
};

export function StageTag({ tag }: { tag: LineTag }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
        TAG_TONE[tag],
      )}
    >
      {LINE_TAG_LABEL[tag]}
    </span>
  );
}
