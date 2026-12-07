"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Clock,
  ShieldCheck,
  ArrowUpRight,
  FileText,
  Lock,
  CheckCircle2,
} from "lucide-react";
import { SectionHeading, SectionWrap } from "./section-primitives";
import { DetailModal, ModalField } from "../detail-modal";
import { JournalCover } from "../journal-cover";
import { SECTION_IMAGES } from "@/lib/section-images";
import {
  BitBox,
  GB_ACTION,
  GB_LABEL,
  TONE_LABEL,
  TONE_PILL,
  type GridTone,
} from "../gridbox";
import { cn } from "@/lib/utils";

export type CaseStudyItem = {
  id: string;
  slug: string;
  title: string;
  category: string;
  context: string;
  challenge: string;
  role: string;
  intervention: string;
  systemBuilt: string;
  outcome: string;
  evidenceStatus: string;
  confidentiality: string;
  readTime: number;
  featured: boolean;
  /** Optional cover; a case study without one renders as before. */
  coverImage?: string | null;
  coverAlt?: string | null;
  coverFocus?: string | null;
  coverCaption?: string | null;
  coverRatio?: string | null;
};

export function CaseStudies({ items }: { items: CaseStudyItem[] }) {
  const [active, setActive] = useState<CaseStudyItem | null>(null);
  // A cover picture takes the first row of its card. When only some cards
  // have one, every card spans ten rows and the header of a card without a
  // cover takes the first two, so the field labels still start at the same
  // height in all of them.
  const anyCover = items.some((item) => item.coverImage);

  return (
    <SectionWrap id="case-studies" className="bg-blue-50/40 dark:bg-blue-950/20">
      <SectionHeading
        image={SECTION_IMAGES.caseStudies}
        eyebrow="Featured Case Studies"
        title={
          <>
            Three verified stories of{" "}
            <span className="text-grad-momentum">structure replacing chaos</span>.
          </>
        }
        description="Three verified engagements where structure replaced chaos — the context, what was done, and the measurable result. Click a card to read the full story."
      />

      <div className="gb-grid mt-8 grid gap-4 lg:grid-cols-3">
        {items.map((c, i) => {
          return (
            <motion.button
              key={c.id}
              type="button"
              onClick={() => setActive(c)}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.45, delay: i * 0.08 }}
              className={cn(
                "gb-card gb-card--9 group relative flex flex-col overflow-hidden rounded-3xl border border-ink-200 dark:border-blue-800/30 bg-white dark:bg-ink-900 text-left shadow-soft dark:shadow-none transition-all duration-300 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-orange-500/10 dark:hover:shadow-none hover:border-orange-200 dark:hover:border-orange-700/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 card-hover-sweep hover-glow-blue",
                (c.coverImage || anyCover) && "gb-card--10",
              )}
            >
              {c.coverImage ? (
                <JournalCover
                  cover={{
                    url: c.coverImage,
                    alt: c.coverAlt || c.title,
                    focus: c.coverFocus,
                    caption: c.coverCaption,
                    ratio: c.coverRatio,
                  }}
                  showCaption={false}
                  className="rounded-none border-0 border-b shadow-none"
                />
              ) : null}

              {/* header with large number + structured diagram */}
              <div
                className={cn(
                  "relative grad-intelligence p-6 text-white overflow-hidden",
                  anyCover && !c.coverImage && "lg:row-span-2 lg:flex lg:flex-col lg:justify-between",
                )}
              >
                {/* Large watermark number in background */}
                <span
                  className="pointer-events-none absolute -right-3 -bottom-3 font-display text-[7rem] font-extrabold leading-none text-white/10 transition-all duration-500 group-hover:scale-110 group-hover:text-orange-500/20 dark:group-hover:text-orange-400/20 select-none"
                  aria-hidden="true"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="flex items-center justify-between relative">
                  <span className="font-display text-5xl font-extrabold leading-none text-white/90 transition-transform duration-300 group-hover:scale-105 origin-left">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="rounded-full bg-white/90 px-2.5 py-1 text-label font-semibold uppercase tracking-wider text-blue-700 transition-transform duration-300 group-hover:scale-105">
                    {c.category.replace("-", " & ")}
                  </span>
                </div>
                {/* mini structured diagram with animated progress fill */}
                <div className="mt-4 flex items-center gap-1.5 relative">
                  {[0, 1, 2, 3, 4].map((n) => (
                    <span
                      key={n}
                      className="h-1.5 flex-1 rounded-full overflow-hidden"
                      style={{
                        background:
                          n === 3
                            ? "#FF751F"
                            : "rgba(255,255,255,0.3)",
                      }}
                    >
                      {/* Animated progress bar fill on scroll into view */}
                      {n === 3 && (
                        <motion.span
                          className="block h-full bg-orange-300/60 rounded-full"
                          initial={{ width: "0%" }}
                          whileInView={{ width: "100%" }}
                          viewport={{ once: true }}
                          transition={{ duration: 1.2, delay: 0.3 + i * 0.15, ease: [0.16, 1, 0.3, 1] }}
                        />
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Gradient overlay at bottom fading from transparent to the card surface */}
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-3xl bg-gradient-to-t from-white/80 to-transparent dark:from-ink-900/80"
                aria-hidden="true"
              />
              <h3 className="px-6 pt-6 font-display text-lg font-bold leading-snug text-ink-900">
                {c.title}
              </h3>

              {/* One grid row per field, so the five labels line up across
                  the cards even when a value wraps to more lines in one of
                  them. The card shares its rows with the grid (gb-card--9,
                  or gb-card--10 when a cover picture takes the first row). */}
              <div className="mt-3 px-6 text-sm">
                <Row label="Context" value={c.context} />
              </div>
              <div className="mt-2.5 px-6 text-sm">
                <Row label="Challenge" value={c.challenge} tone="challenge" />
              </div>
              <div className="mt-2.5 px-6 text-sm">
                <Row label="Role" value={c.role} />
              </div>
              <div className="mt-2.5 px-6 text-sm">
                <Row label="Intervention" value={c.intervention} tone="solution" />
              </div>
              <div className="mt-2.5 px-6 text-sm">
                <Row label="System built" value={c.systemBuilt} tone="solution" />
              </div>

              {/* outcome marker */}
              <BitBox
                tone="outcome"
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified outcome
                  </span>
                }
                className="mx-6 mt-4"
                valueClassName="font-medium text-ink-800 dark:text-ink-200"
              >
                {c.outcome}
              </BitBox>

              <div className="gb-foot mt-4 px-6 pb-6">
                <div className="flex items-center justify-between gap-2 border-t border-ink-100 pt-4 dark:border-blue-800/20">
                  <span className="inline-flex items-center gap-1.5 text-xs text-ink-500 dark:text-ink-600">
                    <Clock className="h-3.5 w-3.5" />
                    {c.readTime} min read
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <FileText className="h-3.5 w-3.5" />
                    {c.confidentiality.replace("-", " ")}
                  </span>
                  <span className={GB_ACTION}>
                    Read
                    <ArrowUpRight className="h-3.5 w-3.5 arrow-hover-animate" />
                  </span>
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Case study detail modal */}
      <DetailModal
        open={!!active}
        onClose={() => setActive(null)}
        eyebrow="Case Study"
        accent="momentum"
        title={active?.title ?? ""}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-500">
              <Lock className="h-3.5 w-3.5" />
              Confidentiality:{" "}
              <span className="font-semibold text-ink-700">
                {active?.confidentiality.replace("-", " ") ?? "—"}
              </span>
            </span>
            <a
              href="#contact"
              onClick={() => setActive(null)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
            >
              <ArrowUpRight className="h-4 w-4" />
              Discuss a similar engagement
            </a>
          </div>
        }
      >
        {active && (
          <div className="space-y-5">
            {active.coverImage ? (
              <JournalCover
                cover={{
                  url: active.coverImage,
                  alt: active.coverAlt || active.title,
                  focus: active.coverFocus,
                  caption: active.coverCaption,
                  ratio: active.coverRatio,
                }}
              />
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "rounded-full border px-2.5 py-1 text-label font-semibold uppercase tracking-wider",
                  TONE_PILL.solution,
                )}
              >
                {active.category.replace("-", " & ")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 text-label font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {active.evidenceStatus.replace("-", " ")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-100 dark:bg-ink-800/40 px-2.5 py-1 text-label font-semibold uppercase tracking-wider text-ink-600 dark:text-ink-300">
                <Clock className="h-3 w-3" />
                {active.readTime} min read
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ModalField label="Context" value={active.context} />
              <ModalField label="Challenge" value={active.challenge} accent="orange" />
              <ModalField label="Role" value={active.role} accent="blue" />
              <ModalField label="Intervention" value={active.intervention} />
              <ModalField label="System built" value={active.systemBuilt} accent="blue" />
            </div>

            <BitBox
              tone="outcome"
              label={
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verified outcome
                </span>
              }
              className="rounded-2xl p-5"
              valueClassName="mt-2 text-base font-medium text-ink-800 dark:text-ink-200"
            >
              {active.outcome}
            </BitBox>

            <div className="rounded-xl border border-blue-100 dark:border-blue-800/30 bg-blue-50/40 dark:bg-blue-900/20 p-4 text-xs leading-relaxed text-ink-600 dark:text-ink-300">
              <strong className="font-semibold text-ink-800 dark:text-ink-200">Evidence governance.</strong> This
              case study reports qualitative outcomes only. No fabricated metrics. Where client
              confidentiality applies, identifiers are redacted and outcomes are summarised.
            </div>
          </div>
        )}
      </DetailModal>
    </SectionWrap>
  );
}

function Row({
  label,
  value,
  tone = "meta",
}: {
  label: string;
  value: string;
  tone?: GridTone;
}) {
  // A grid column, not a fixed-width flex item: "Intervention" and "System
  // built" are wider than 6rem at the label size and used to run into the
  // value beside them.
  return (
    <div className="grid grid-cols-[6.75rem_minmax(0,1fr)] items-baseline gap-x-3">
      <div className={cn("min-w-0 pt-0.5", GB_LABEL, TONE_LABEL[tone])}>
        {label}
      </div>
      <div className="min-w-0 text-ink-700 dark:text-ink-200">{value}</div>
    </div>
  );
}
