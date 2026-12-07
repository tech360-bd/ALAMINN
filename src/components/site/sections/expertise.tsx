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
import { StatCard } from "./cards";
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

export function Expertise() {
  const [active, setActive] = useState<ExpertiseModule | null>(null);

  return (
    <SectionWrap id="expertise" className="bg-blue-50/40 dark:bg-blue-950/20">
      <SectionHeading
        image={SECTION_IMAGES.expertise}
        eyebrow="Expertise modules"
        title={
          <>
            Eight systems that turn complexity into{" "}
            <span className="text-grad-momentum">controlled growth</span>.
          </>
        }
        description={
          <>
            Eight focused modules connect operational discipline, growth
            engineering, team performance, education strategy and AI
            governance. Open any module to read the challenge, the solution
            pattern and the connected project.
          </>
        }
      />

      {/* Icon-led module grid. No stock imagery here — eight repeats of one
          portrait would be filler, and the copy is the substance. */}
      <div className="depth-grid mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {EXPERTISE_MODULES.map((m, i) => {
          const Icon = ICONS[m.icon] ?? Workflow;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setActive(m)}
              aria-haspopup="dialog"
              style={{ animationDelay: `${i * 60}ms` }}
              className={cn(
                "group relative flex h-full flex-col rounded-xl border border-ink-200 bg-white p-6 text-left shadow-soft transition-[transform,box-shadow,border-color] duration-200",
                "hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-card focus-outline",
                "dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none dark:hover:border-blue-700/50",
                "motion-reduce:transition-none motion-reduce:hover:translate-y-0",
              )}
            >
              <span
                className="mb-5 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 transition-colors duration-200 group-hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 dark:ring-blue-800/40 dark:group-hover:bg-blue-900/50 motion-reduce:transition-none"
                aria-hidden="true"
              >
                <Icon className="h-5 w-5" />
              </span>

              <span className="mb-2 block text-eyebrow text-orange-700 dark:text-orange-300">
                {m.tags[0] ?? "Capability"}
              </span>

              <h3 className="type-card-title font-display font-semibold leading-snug tracking-[-0.01em] text-ink-900 dark:text-white">
                {m.title}
              </h3>

              <p className="mt-2.5 line-clamp-3 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                {m.solution}
              </p>

              <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-label font-semibold text-blue-700 dark:text-blue-300">
                Read the module
                <ArrowUpRight
                  className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </span>
            </button>
          );
        })}
      </div>

      {/* Capability metrics — short values only, so nothing overflows. */}
      <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard value="8" label="Expertise modules" note="From operations to team performance" />
        <StatCard value="8" label="Engagement stages" note="From understanding to scale" />
        <StatCard value="100%" label="Evidence-led" note="No fabricated metrics" />
        <StatCard value="UTC+6" label="Operating base" note="Dhaka, Bangladesh" compact />
      </div>

      {/* Expertise module detail modal */}
      <DetailModal
        open={!!active}
        onClose={() => setActive(null)}
        eyebrow="Expertise module"
        accent="momentum"
        title={active?.title ?? ""}
        footer={
          <a
            href="#contact"
            onClick={() => setActive(null)}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-700 focus-outline"
          >
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" /> Discuss this expertise
          </a>
        }
      >
        {active && (
          <div className="space-y-5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-700 ring-1 ring-orange-100 dark:bg-orange-900/30 dark:text-orange-300 dark:ring-orange-800/40">
                {(() => {
                  const Icon = ICONS[active.icon] ?? Workflow;
                  return <Icon className="h-6 w-6" aria-hidden="true" />;
                })()}
              </span>
              <p className="text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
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
                    <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
                    {active.challenge}
                  </span>
                }
              />
              <ModalField
                label="Solution pattern"
                accent="blue"
                value={
                  <span className="inline-flex items-start gap-2">
                    <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                    {active.solution}
                  </span>
                }
              />
            </div>

            <div>
              <div className="mb-2 text-eyebrow text-ink-500 dark:text-blue-300">
                Capability tags
              </div>
              <div className="flex flex-wrap gap-2">
                {active.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center rounded-md border border-ink-200 bg-white px-2.5 py-1 text-label text-ink-700 dark:border-blue-800/40 dark:bg-blue-900/30 dark:text-blue-200"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <ModalField
              label="Connected ecosystem project"
              accent="blue"
              value={
                <span className="inline-flex items-center gap-2 font-semibold text-blue-700 dark:text-blue-300">
                  <FolderKanban className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {active.relatedProject}
                </span>
              }
            />

            <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 text-supporting leading-relaxed text-ink-700 dark:border-blue-800/30 dark:bg-blue-900/20 dark:text-blue-200">
              <strong className="font-semibold text-ink-900 dark:text-white">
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
