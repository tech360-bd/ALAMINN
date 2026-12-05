import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Gridbox system — the one colour code and the one text alignment used by
 * every card grid on the site (homepage sections and their link pages).
 *
 * A gridbox card has the same four parts everywhere:
 *
 *   head   icon tile on the left, status pills on the right
 *   title  one or two lines, never centred
 *   body   bit boxes: a small tinted box with an uppercase label and a value
 *   foot   meta on the left (time, date, status), action link on the right
 *
 * The bit boxes carry the colour code. One colour means one thing:
 *
 *   challenge  the problem, need or risk                    orange
 *   solution   the action, method, role or output           blue
 *   outcome    the verified result or evidence status       emerald
 *   meta       everything else (context, tags, timing)      ink
 *
 * Labels use the darker step of each ramp so they pass WCAG AA (4.5:1) on
 * the tinted box in both themes; the earlier `text-ink-400` (2.58:1) and
 * `text-orange-700` on orange-50 (4.04:1) labels did not.
 *
 * Alignment lives in `globals.css` under "Gridbox alignment": `.gb-card`
 * pins `.gb-foot` to the bottom, and `.gb-card--N` shares the card's rows
 * with the grid so every card in a row lines up.
 */
export type GridTone = "challenge" | "solution" | "outcome" | "meta";

/** Tinted surface of a bit box or pill. */
export const TONE_BOX: Record<GridTone, string> = {
  challenge:
    "border-orange-200 bg-orange-50 dark:border-orange-800/40 dark:bg-orange-950/30",
  solution: "border-blue-200 bg-blue-50 dark:border-blue-800/40 dark:bg-blue-950/30",
  outcome:
    "border-emerald-200 bg-emerald-50 dark:border-emerald-800/40 dark:bg-emerald-950/30",
  meta: "border-ink-200 bg-ink-50 dark:border-blue-800/30 dark:bg-ink-800/40",
};

/** Label text on a tinted surface. */
export const TONE_LABEL: Record<GridTone, string> = {
  challenge: "text-orange-800 dark:text-orange-300",
  solution: "text-blue-700 dark:text-blue-300",
  outcome: "text-emerald-700 dark:text-emerald-300",
  // `dark:text-ink-600`, not a lighter step: the dark-mode adaptation in
  // globals.css turns ink-300…500 into the blue accent, which would make a
  // neutral label look like a solution label.
  meta: "text-ink-500 dark:text-ink-600",
};

/** Small status pill: border, surface and text in one class. */
export const TONE_PILL: Record<GridTone, string> = {
  challenge: cn(TONE_BOX.challenge, TONE_LABEL.challenge),
  solution: cn(TONE_BOX.solution, TONE_LABEL.solution),
  outcome: cn(TONE_BOX.outcome, TONE_LABEL.outcome),
  meta: cn(TONE_BOX.meta, TONE_LABEL.meta),
};

/** Icon tile. */
export const TONE_ICON: Record<GridTone, string> = {
  challenge: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
  solution: "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  outcome:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  meta: "bg-ink-100 text-ink-600 dark:bg-ink-800/40 dark:text-ink-300",
};

/** Marker dot or bullet. */
export const TONE_DOT: Record<GridTone, string> = {
  challenge: "bg-orange-500",
  solution: "bg-blue-600",
  outcome: "bg-emerald-600",
  meta: "bg-ink-400",
};

/** The action link in a card footer. */
export const GB_ACTION =
  "inline-flex items-center gap-1 text-xs font-semibold text-blue-700 transition-colors group-hover:text-orange-800 dark:text-blue-300 dark:group-hover:text-orange-300";

/** The card surface used by the link pages. */
export const GB_CARD_SURFACE =
  "rounded-2xl border border-ink-200 bg-white shadow-soft transition-all hover:-translate-y-1 hover:border-blue-300 hover:shadow-card dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none dark:hover:border-blue-600/50 dark:hover:shadow-none";

/** The footer row of a card: a hairline, meta on the left, action on the right. */
export const GB_FOOT =
  "gb-foot mt-4 flex items-center justify-between gap-2 border-t border-ink-100 pt-3 dark:border-blue-800/20";

/** The meta text in a card footer. */
export const GB_META = "text-[11px] text-ink-500 dark:text-ink-600";

/** The uppercase label shared by every bit box, pill and field row. */
export const GB_LABEL =
  "text-[10px] font-semibold uppercase tracking-wider";

/**
 * One bit box: a tinted box with an uppercase label and a value.
 * `tone` is the colour code above; the default is neutral.
 */
export function BitBox({
  tone = "meta",
  label,
  children,
  className,
  valueClassName,
}: {
  tone?: GridTone;
  label: ReactNode;
  children: ReactNode;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <div className={cn("rounded-xl border p-3", TONE_BOX[tone], className)}>
      <div className={cn(GB_LABEL, TONE_LABEL[tone])}>{label}</div>
      <div
        className={cn(
          "mt-1 text-sm leading-relaxed text-ink-700 dark:text-ink-200",
          valueClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * One field row without a box: label above value. Used for meta facts that
 * do not need a tinted surface (audience, prep, read time).
 */
export function FieldRow({
  tone = "meta",
  label,
  children,
  className,
}: {
  tone?: GridTone;
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className={cn(GB_LABEL, TONE_LABEL[tone])}>{label}</div>
      <div className="mt-0.5 text-xs leading-relaxed text-ink-700 dark:text-ink-200">
        {children}
      </div>
    </div>
  );
}
