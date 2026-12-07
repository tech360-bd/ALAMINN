"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Workflow,
  TrendingUp,
  GraduationCap,
  Handshake,
  Sparkles,
  Database,
  Users,
  LayoutTemplate,
  ShieldCheck,
  Lock,
  ArrowUpRight,
  type LucideIcon,
} from "lucide-react";
import { SectionHeading, SectionWrap } from "./section-primitives";
import { DetailModal, ModalField } from "../detail-modal";
import { SECTION_IMAGES } from "@/lib/section-images";
import {
  BitBox,
  FieldRow,
  TONE_ICON,
  TONE_PILL,
  type GridTone,
} from "../gridbox";
import { cn } from "@/lib/utils";

const CATEGORY_ICON: Record<string, LucideIcon> = {
  "operational-transformation": Workflow,
  "sales-workflow": TrendingUp,
  "student-journey": GraduationCap,
  "partnership-development": Handshake,
  "automation-systems": Sparkles,
  "crm-implementation": Database,
  "team-accountability": Users,
  "platform-development": LayoutTemplate,
};

/** "evidence-uploaded" → "Evidence uploaded"; the raw value is a slug. */
function evidenceLabel(status: string): string {
  const words = status.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type ImpactItem = {
  id: string;
  category: string;
  challenge: string;
  role: string;
  action: string;
  outcome: string;
  evidenceStatus: string;
  confidentiality: string;
};

export function Impact({ items }: { items: ImpactItem[] }) {
  const [active, setActive] = useState<ImpactItem | null>(null);

  return (
    <SectionWrap id="impact" className="bg-ink-50/60 dark:bg-ink-900/50">
      <SectionHeading
        image={SECTION_IMAGES.impact}
        eyebrow="Selected Impact"
        title={
          <>
            Evidence-controlled outcomes —{" "}
            <span className="text-grad-intelligence">no fabricated numbers</span>.
          </>
        }
        description="Selected outcomes from engagements with education institutions, technology teams and partnership programs. Click any card to read the context and result."
      />

      <div className="gb-grid mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item, i) => {
          const Icon = CATEGORY_ICON[item.category] ?? ShieldCheck;
          return (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => setActive(item)}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.4, delay: i * 0.05 }}
              className="gb-card gb-card--6 group relative overflow-hidden rounded-2xl border border-ink-200 dark:border-blue-800/30 bg-white dark:bg-ink-900 p-5 text-left shadow-soft dark:shadow-none transition-all hover:-translate-y-1 hover:shadow-card dark:hover:shadow-none card-hover-sweep hover-glow-blue card-bottom-reveal"
            >
              {/* Hover glow overlay */}
              <div className="pointer-events-none absolute inset-0 rounded-2xl opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{ boxShadow: "inset 0 0 0 1px rgba(11,99,206,0.08), 0 0 20px rgba(11,99,206,0.06)" }}
              />
              <div className="gb-head flex items-start justify-between gap-3">
                <span
                  className={cn(
                    "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl icon-hover-scale",
                    TONE_ICON.solution,
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div className="flex min-w-0 flex-col items-end gap-1">
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-label font-semibold uppercase tracking-wider",
                      TONE_PILL[evidenceTone(item.evidenceStatus)],
                    )}
                  >
                    {evidenceLabel(item.evidenceStatus)}
                  </span>
                  <span className="text-label text-ink-500 dark:text-ink-600">
                    {item.confidentiality.replace(/-/g, " ")}
                  </span>
                </div>
              </div>

              <div className="mt-4 text-label font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                {item.category.replace(/-/g, " ")}
              </div>

              {/* Plain labelled rows, not boxes: three tinted panels per card
                  turned six cards into a wall of chrome and pushed the one
                  field that matters — the outcome — into the same weight. */}
              <p className="mt-2 text-sm font-medium leading-relaxed text-ink-800 dark:text-ink-200">
                {item.challenge}
              </p>
              <FieldRow label="Role" className="mt-3">
                {item.role}
              </FieldRow>
              <FieldRow label="Action" className="mt-3">
                {item.action}
              </FieldRow>
              <BitBox
                tone="outcome"
                label="Outcome"
                className="mt-3"
                valueClassName="font-medium text-ink-800 dark:text-ink-200 line-clamp-3"
              >
                {item.outcome}
              </BitBox>

              {/* outcome marker */}
              <span className="absolute bottom-0 right-0 h-1 w-12 bg-gradient-to-r from-transparent to-emerald-500" />
            </motion.button>
          );
        })}
      </div>

      {/* Impact detail modal */}
      <DetailModal
        open={!!active}
        onClose={() => setActive(null)}
        eyebrow="Impact Record"
        accent="intelligence"
        title={active ? evidenceLabel(active.category) : ""}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-500">
              <Lock className="h-3.5 w-3.5" />
              Confidentiality:{" "}
              <span className="font-semibold text-ink-700">
                {active?.confidentiality.replace(/-/g, " ") ?? "—"}
              </span>
            </span>
            <a
              href="#contact"
              onClick={() => setActive(null)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
            >
              <ArrowUpRight className="h-4 w-4" />
              Start a similar engagement
            </a>
          </div>
        }
      >
        {active && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-label font-semibold uppercase tracking-wider ${
                  active.evidenceStatus === "verified"
                    ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300"
                }`}
              >
                <ShieldCheck className="h-3 w-3" />
                {evidenceLabel(active.evidenceStatus)}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-100 dark:bg-ink-800/40 px-2.5 py-1 text-label font-semibold uppercase tracking-wider text-ink-600 dark:text-ink-300">
                <Lock className="h-3 w-3" />
                {active.confidentiality.replace(/-/g, " ")}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ModalField label="Challenge" value={active.challenge} accent="orange" />
              <ModalField label="Role" value={active.role} accent="blue" />
            </div>

            <ModalField label="Action taken" value={active.action} />

            {/* Emerald, like the card's outcome and `evidenceTone()`: orange is
                reserved for a challenge that still needs attention, so an
                outcome must not wear it. */}
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/30 bg-emerald-50/60 dark:bg-emerald-900/20 p-5">
              <div className="flex items-center gap-1.5 text-label font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                {evidenceTone(active.evidenceStatus) === "outcome"
                  ? "Verified outcome"
                  : "Reported outcome"}
              </div>
              <div className="mt-2 text-base font-medium leading-relaxed text-ink-800 dark:text-ink-200">
                {active.outcome}
              </div>
            </div>

            <div className="rounded-xl border border-blue-100 dark:border-blue-800/30 bg-blue-50/40 dark:bg-blue-900/20 p-4 text-xs leading-relaxed text-ink-600 dark:text-ink-300">
              <strong className="font-semibold text-ink-800 dark:text-ink-200">No fabricated metrics.</strong> Where
              verified quantitative data is not available, outcomes are reported as qualitative
              narratives. This is a deliberate truth-and-evidence governance choice.
            </div>
          </div>
        )}
      </DetailModal>
    </SectionWrap>
  );
}

/** Verified evidence is an outcome; anything else still needs attention. */
function evidenceTone(status: string): GridTone {
  return status === "verified" ? "outcome" : "challenge";
}
