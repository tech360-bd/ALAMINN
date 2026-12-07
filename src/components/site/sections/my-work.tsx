"use client";

/**
 * MyWork — premium "My Work" section showcasing engagement highlights.
 *
 * Renders 6 qualitative work-highlight cards (operations, education, AI,
 * CRM, growth, partnerships). No fabricated metrics — each card lists the
 * qualitative outcomes of the engagement type.
 */
import { motion } from "framer-motion";
import {
  Workflow,
  GraduationCap,
  Sparkles,
  Database,
  Rocket,
  Handshake,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { MY_WORK_HIGHLIGHTS, type WorkHighlight } from "@/lib/site-data";
import { SECTION_IMAGES } from "@/lib/section-images";
import { SectionImage } from "./section-primitives";
import { GB_ACTION, TONE_DOT, TONE_LABEL } from "../gridbox";

const ICONS: Record<WorkHighlight["icon"], LucideIcon> = {
  Workflow,
  GraduationCap,
  Sparkles,
  Database,
  Rocket,
  Handshake,
};

export function MyWork() {
  return (
    <section
      id="my-work"
      aria-labelledby="my-work-heading"
      className="relative overflow-hidden py-20 sm:py-24 lg:py-28"
    >
      <div className="absolute inset-0 grad-ambient opacity-50" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -left-40 top-20 h-[480px] w-[480px] rounded-full opacity-40 blur-3xl"
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(circle, rgba(11,99,206,0.18), transparent 60%)",
        }}
      />

      <div className="relative mx-auto max-w-[1320px] px-4 sm:px-6">
        {/* Heading. On desktop it shares a row with the picture. */}
        <div className="lg:grid lg:grid-cols-12 lg:items-center lg:gap-12">
        <div className="mx-auto max-w-2xl text-center lg:col-span-7 lg:mx-0 lg:text-left">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-eyebrow text-orange-700"
          >
            <Workflow className="h-3.5 w-3.5" />
            My Work
          </motion.div>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="mt-4 font-display text-[clamp(2.25rem,3vw,3rem)] font-extrabold leading-[1.08] tracking-[-0.028em] text-ink-950 text-balance [text-wrap:balance]"
          >
            What I build, end to end
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.05 }}
            className="mt-4 text-base text-ink-500 sm:text-lg"
          >
            Systems across operations, education, AI, CRM, growth and
            partnerships — each with structured outcomes, not vanity metrics.
          </motion.p>
        </div>

          {/* The picture shares the heading row on desktop and stacks under
              the copy on phones. A centred banner between a centred heading
              and the grid left two voids, and hiding it outright left an
              <img> that never loaded. */}
          <div className="mt-10 lg:col-span-5 lg:mt-0">
            <SectionImage
              {...SECTION_IMAGES.myWork}
              shape="landscape"
              sizes="(max-width: 1023px) 100vw, 520px"
            />
          </div>
        </div>

        {/* Cards grid */}
        <div className="gb-grid mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MY_WORK_HIGHLIGHTS.map((item, i) => {
            const Icon = ICONS[item.icon];
            return (
              <motion.article
                key={item.id}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ duration: 0.5, delay: (i % 3) * 0.08 }}
                className="gb-card gb-card--4 group relative overflow-hidden rounded-2xl border border-blue-900/10 bg-white shadow-soft transition-all duration-300 hover:-translate-y-1.5 hover:shadow-lg"
              >
                {/* Icon header */}
                <div className="relative flex items-center gap-3 border-b border-ink-100 bg-gradient-to-br from-blue-500/10 to-blue-600/5 p-5">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div
                      className={`text-label font-bold uppercase tracking-widest ${TONE_LABEL.solution}`}
                    >
                      {item.tag}
                    </div>
                    <h3 className="font-display text-base font-bold leading-snug text-ink-950">
                      {item.title}
                    </h3>
                  </div>
                </div>

                {/* Body */}
                <p className="px-5 pt-5 text-sm leading-relaxed text-ink-600">
                  {item.description}
                </p>
                <ul className="mt-4 space-y-2 px-5">
                  {item.outcomes.map((o) => (
                    <li
                      key={o}
                      className="flex items-start gap-2 text-xs text-ink-600"
                    >
                      <span
                        className={`mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT.outcome}`}
                      />
                      {o}
                    </li>
                  ))}
                </ul>
                <a
                  href="#work-with-me"
                  className={`gb-foot mt-5 px-5 pb-5 ${GB_ACTION}`}
                >
                  Explore engagement
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </a>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
