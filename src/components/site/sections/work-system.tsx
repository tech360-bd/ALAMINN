"use client";

import {
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  CheckCircle2,
  Target,
  FileOutput,
  GitBranch,
  UserRound,
  Flag,
} from "lucide-react";
import { SectionHeading, SectionWrap } from "./section-primitives";
import { WORK_STAGES } from "@/lib/site-data";
import { SECTION_IMAGES } from "@/lib/section-images";

/**
 * WorkSystem — the eight-stage path from understanding to scale.
 *
 * One list of stages, one detail panel per stage, in a single DOM for every
 * width:
 *   Mobile   → a vertical path; the open panel sits under its stage
 *   Tablet   → two rows of four stages; the open panel sits below
 *   Desktop  → one row of eight stages from 1280px; the open panel sits below
 *
 * The server HTML contains all eight panels, so the section is complete
 * without JavaScript. After hydration the seven panels that are not open are
 * hidden and the stage buttons report their state.
 *
 * Depth is plain CSS: the open stage's tile rises toward the viewer, and the
 * detail panel is a base slab with four cards layered over it. Touch and
 * reduced-motion users get the same layout without the transforms.
 */

const FIELDS = [
  { key: "objective", label: "Objective", icon: Target, accent: "blue" },
  { key: "output", label: "Output", icon: FileOutput, accent: "blue" },
  { key: "decision", label: "Decision", icon: GitBranch, accent: "orange" },
  { key: "role", label: "Responsible role", icon: UserRound, accent: "orange" },
] as const;

const subscribe = () => () => undefined;

/** False in the server HTML and without JavaScript, true after hydration. */
function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

export function WorkSystem() {
  const [active, setActive] = useState(0);
  const hydrated = useHydrated();
  const nodes = useRef<(HTMLButtonElement | null)[]>([]);
  const last = WORK_STAGES.length - 1;

  function select(index: number, moveFocus = false) {
    const next = Math.min(last, Math.max(0, index));
    setActive(next);
    if (moveFocus) nodes.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    // Arrow keys walk the path. On the stacked layout the path runs down.
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    if (event.key in step) {
      event.preventDefault();
      select(index + step[event.key]);
      nodes.current[
        Math.min(last, Math.max(0, index + step[event.key]))
      ]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      select(0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      select(last, true);
    }
  }

  return (
    <SectionWrap id="work-system" className="bg-white dark:bg-ink-900/50">
      <SectionHeading
        image={SECTION_IMAGES.workSystem}
        eyebrow="The Work System"
        title={
          <>
            How I turn complex goals into{" "}
            <span className="text-grad-intelligence ws-accent">
              working systems
            </span>
            .
          </>
        }
        description="An eight-stage path from understanding to scale — each stage with a clear objective, output, decision, responsible role and measurable checkpoint."
      />

      <div className="ws mt-10 flex flex-col md:mt-12 md:block">
        <div className="ws-track contents md:grid md:grid-cols-4 md:gap-x-3 md:gap-y-5 xl:grid-cols-8">
          {WORK_STAGES.map((s, i) => {
            const isActive = i === active;
            const isDone = i < active;
            // The leg from this stage to the next one.
            const leg =
              i + 1 < active
                ? "leg-done"
                : i + 1 === active
                  ? "leg-current"
                  : "";
            return (
              <button
                key={s.id}
                ref={(el) => {
                  nodes.current[i] = el;
                }}
                type="button"
                onClick={() => select(i)}
                onKeyDown={(event) => onKeyDown(event, i)}
                aria-expanded={hydrated ? isActive : undefined}
                aria-controls={hydrated ? `ws-panel-${s.id}` : undefined}
                style={{ "--ws-order": i * 2 + 1 } as CSSProperties}
                className={`ws-node group relative flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left md:w-auto md:flex-col md:items-center md:gap-0 md:p-0 md:text-center ${
                  isActive
                    ? "is-active bg-orange-50/70 md:bg-transparent dark:bg-orange-950/20 dark:md:bg-transparent"
                    : ""
                } ${isDone ? "is-done" : ""} ${leg}`}
              >
                <span
                  className={`ws-node__badge inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 font-display text-base font-extrabold transition-colors duration-300 ${
                    isActive
                      ? "border-orange-500 bg-orange-600 text-white shadow-orange ring-4 ring-orange-500/20"
                      : isDone
                        ? "border-blue-300 bg-blue-600 text-white"
                        : "border-ink-200 bg-white text-ink-500 group-hover:border-blue-400 dark:border-blue-800/30 dark:bg-ink-900 dark:text-ink-400 dark:group-hover:border-blue-600/50"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={`ws-node__card flex min-w-0 flex-col md:mt-3 md:w-full md:rounded-2xl md:border md:px-2 md:py-3 ${
                    isActive
                      ? "md:border-orange-300 md:bg-white md:shadow-card dark:md:border-orange-500/40 dark:md:bg-ink-900"
                      : "md:border-ink-200 md:bg-white md:shadow-soft dark:md:border-blue-800/30 dark:md:bg-ink-900 dark:md:shadow-none"
                  }`}
                >
                  <span
                    className={`ws-node__title text-sm font-semibold md:text-[13px] ${
                      isActive
                        ? "text-orange-700 dark:text-orange-300"
                        : "text-ink-700 dark:text-ink-300"
                    }`}
                  >
                    {s.title}
                  </span>
                  <span className="ws-node__output text-xs text-ink-500 dark:text-ink-400">
                    {s.output}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="ws-panels contents md:mt-8">
          {WORK_STAGES.map((s, i) => (
            <article
              key={s.id}
              id={`ws-panel-${s.id}`}
              aria-labelledby={`ws-stage-${s.id}`}
              hidden={hydrated && i !== active}
              style={{ "--ws-order": i * 2 + 2 } as CSSProperties}
              className={`ws-panel relative ml-14 md:ml-0 ${i === active ? "is-active" : ""}`}
            >
              <div className="ws-panel__grid grid items-stretch gap-3 lg:grid-cols-12 lg:gap-0">
                {/* base layer — stretches with the field grid so the panel
                    does not end in a dead band under the gradient card. */}
                <div className="ws-summary grad-intelligence flex flex-col rounded-2xl p-6 text-white lg:col-span-4 lg:rounded-3xl lg:p-7">
                  <div className="eyebrow text-orange-300">
                    Stage {String(i + 1).padStart(2, "0")} / 08
                  </div>
                  <h3
                    id={`ws-stage-${s.id}`}
                    className="mt-2 font-display text-2xl font-extrabold sm:text-3xl"
                  >
                    {s.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-blue-100">
                    {s.objective}
                  </p>
                  <div className="mt-auto inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-label font-medium [margin-top:1.5rem] lg:[margin-top:auto]">
                    <Flag
                      className="h-3.5 w-3.5 shrink-0 text-orange-300"
                      aria-hidden="true"
                    />
                    Checkpoint: {s.checkpoint}
                  </div>
                </div>

                {/* cards layered over the base */}
                <dl className="ws-fields depth-grid grid gap-2.5 sm:grid-cols-2 lg:col-span-8 lg:-ml-8 lg:my-5 lg:gap-3">
                  {FIELDS.map((field, j) => {
                    const Icon = field.icon;
                    return (
                      <div
                        key={field.key}
                        style={{ "--ws-i": j } as CSSProperties}
                        className="ws-field x-card rounded-2xl border border-ink-200 bg-white p-5 shadow-soft dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none"
                      >
                        <dt className="flex items-center gap-2">
                          <span
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                              field.accent === "blue"
                                ? "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                                : "bg-orange-50 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300"
                            }`}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="text-label font-semibold uppercase tracking-wider text-ink-500 dark:text-ink-600">
                            {field.label}
                          </span>
                        </dt>
                        <dd className="mt-3 font-display text-base font-bold text-ink-900 dark:text-ink-100">
                          {s[field.key]}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            </article>
          ))}
        </div>
      </div>
    </SectionWrap>
  );
}
