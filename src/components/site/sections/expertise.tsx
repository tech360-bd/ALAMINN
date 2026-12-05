"use client";

import { useState } from "react";
import {
  Workflow,
  TrendingUp,
  GraduationCap,
  Handshake,
  Sparkles,
  Database,
  Megaphone,
  Users,
  ArrowUpRight,
  Target,
  Lightbulb,
  FolderKanban,
  type LucideIcon,
} from "lucide-react";
import { SectionHeading, SectionWrap } from "./section-primitives";
import { EXPERTISE_MODULES, type ExpertiseModule } from "@/lib/site-data";
import { DetailModal, ModalField } from "../detail-modal";
import { SECTION_IMAGES } from "@/lib/section-images";
import {
  BitBox,
  GB_ACTION,
  GB_META,
  TONE_DOT,
  TONE_PILL,
  type GridTone,
} from "../gridbox";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  Workflow,
  TrendingUp,
  GraduationCap,
  Handshake,
  Sparkles,
  Database,
  Megaphone,
  Users,
};

/** The colour key shown above the grid: one colour, one meaning. */
const TONE_KEY: { tone: GridTone; label: string }[] = [
  { tone: "challenge", label: "Challenge" },
  { tone: "solution", label: "Solution" },
  { tone: "outcome", label: "Outcome" },
  { tone: "meta", label: "Details" },
];

export function Expertise() {
  const [active, setActive] = useState<ExpertiseModule | null>(null);

  return (
    <SectionWrap id="expertise" className="bg-blue-50/40 dark:bg-blue-950/20">
      <SectionHeading
        image={SECTION_IMAGES.expertise}
        eyebrow="Expertise Command Grid"
        title={
          <>
            Eight systems that turn complexity into{" "}
            <span className="text-grad-momentum">controlled growth</span>.
          </>
        }
        description="Eight focused modules connect operational discipline, growth engineering, team performance, education strategy and AI governance. Click any card to explore."
      />

      {/* colour key */}
      <ul className="mt-6 flex flex-wrap gap-2" aria-label="Colour key">
        {TONE_KEY.map((k) => (
          <li
            key={k.tone}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
              TONE_PILL[k.tone],
            )}
          >
            <span
              className={cn("h-2 w-2 rounded-full", TONE_DOT[k.tone])}
              aria-hidden="true"
            />
            {k.label}
          </li>
        ))}
      </ul>

      {/* The grid has depth: pointing at a card lifts it toward the viewer. */}
      <div className="depth-grid gb-grid mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {EXPERTISE_MODULES.map((m, i) => {
          const Icon = ICONS[m.icon] ?? Workflow;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setActive(m)}
              className="x-card gb-card gb-card--5 rise-in group relative overflow-hidden rounded-2xl border border-ink-200 bg-white p-5 text-left shadow-soft card-hover-sweep dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              {/* shimmer glow on hover */}
              <div
                className="pointer-events-none absolute inset-0 rounded-2xl shimmer opacity-0 transition-opacity duration-300 group-hover:opacity-30"
                aria-hidden="true"
              />

              {/* signal line on hover */}
              <div
                className="absolute left-0 top-0 h-full w-0.5 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{
                  background: "linear-gradient(180deg, #0B63CE, #F26113)",
                }}
                aria-hidden="true"
              />

              {/* node indicator */}
              <div className="gb-head flex items-start justify-between">
                <span className="x-card__icon inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition-all duration-200 icon-hover-scale dark:bg-blue-900/30 dark:text-blue-300">
                  <Icon className="h-5 w-5" />
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full bg-blue-200 transition-colors group-hover:bg-orange-500"
                  aria-hidden="true"
                />
              </div>

              <h3 className="type-card-title x-card__title mt-4 font-display text-ink-900">
                {m.title}
              </h3>

              <div className="mt-3 grid grid-rows-2 gap-2">
                <BitBox tone="challenge" label="Challenge" className="h-full">
                  {m.challenge}
                </BitBox>
                <BitBox tone="solution" label="Solution" className="h-full">
                  {m.solution}
                </BitBox>
              </div>

              <div className="mt-3 flex flex-wrap content-start gap-1.5">
                {m.tags.map((t) => (
                  <span
                    key={t}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[10px] font-medium",
                      TONE_PILL.meta,
                    )}
                  >
                    {t}
                  </span>
                ))}
              </div>

              <div className="gb-foot mt-4 flex items-center justify-between gap-3 border-t border-ink-100 pt-3 dark:border-blue-800/20">
                <span className={GB_META}>
                  Related:{" "}
                  <span className="font-semibold text-ink-800 dark:text-ink-300">
                    {m.relatedProject}
                  </span>
                </span>
                <span className={GB_ACTION}>
                  Explore
                  <ArrowUpRight className="h-3.5 w-3.5 arrow-hover-animate" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Expertise module detail modal */}
      <DetailModal
        open={!!active}
        onClose={() => setActive(null)}
        eyebrow="Expertise Module"
        accent="momentum"
        title={active?.title ?? ""}
        footer={
          <a
            href="#contact"
            onClick={() => setActive(null)}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
          >
            <ArrowUpRight className="h-4 w-4" />
            Discuss this expertise
          </a>
        }
      >
        {active && (
          <div className="space-y-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl grad-momentum text-white shadow-orange">
                {(() => {
                  const Icon = ICONS[active.icon] ?? Workflow;
                  return <Icon className="h-6 w-6" />;
                })()}
              </span>
              <p className="text-sm leading-relaxed text-ink-600">
                A structured capability within the operating system — addressing
                a specific operational challenge with a defined solution pattern
                and connected ecosystem project.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ModalField
                label="Challenge"
                accent="orange"
                value={
                  <span className="inline-flex items-start gap-2">
                    <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" />
                    {active.challenge}
                  </span>
                }
              />
              <ModalField
                label="Solution pattern"
                accent="blue"
                value={
                  <span className="inline-flex items-start gap-2">
                    <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                    {active.solution}
                  </span>
                }
              />
            </div>

            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                Capability tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {active.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-700"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <ModalField
              label="Connected ecosystem project"
              accent="blue"
              value={
                <span className="inline-flex items-center gap-2 font-semibold text-blue-700">
                  <FolderKanban className="h-4 w-4" />
                  {active.relatedProject}
                </span>
              }
            />

            <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 text-xs leading-relaxed text-ink-600 dark:border-blue-800/30 dark:bg-blue-900/20 dark:text-ink-300">
              <strong className="font-semibold text-ink-800 dark:text-ink-200">
                How engagement works.
              </strong>{" "}
              Every engagement begins with a discovery conversation, moves
              through diagnosis, structure, build, execution and measurement —
              and ends with a reviewed, evidence-led outcome. No work begins
              without a signed context brief.
            </div>
          </div>
        )}
      </DetailModal>
    </SectionWrap>
  );
}
