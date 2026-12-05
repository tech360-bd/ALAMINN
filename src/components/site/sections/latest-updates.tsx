"use client";

/**
 * LatestUpdates — premium "professional posts" rail.
 *
 * Shows the most recent professional posts/insights. Accepts DB-sourced
 * articles at runtime (from the Article table); falls back to the static
 * LATEST_UPDATES_FALLBACK set when no articles are available.
 *
 * Truth & evidence governance: post excerpts are qualitative. No fabricated
 * metrics, dates of "clients served" or invented achievements.
 */
import { motion } from "framer-motion";
import { ArrowUpRight, Clock, Newspaper } from "lucide-react";
import { LATEST_UPDATES_FALLBACK, type LatestUpdate } from "@/lib/site-data";
import { SECTION_IMAGES } from "@/lib/section-images";
import { SectionImage } from "./section-primitives";
import { GB_ACTION, TONE_PILL } from "../gridbox";
import { cn } from "@/lib/utils";

interface LatestUpdatesProps {
  /** DB-sourced articles (optional). Falls back to static set. */
  articles?: LatestUpdate[];
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function LatestUpdates({ articles }: LatestUpdatesProps) {
  const items = (articles && articles.length > 0 ? articles : LATEST_UPDATES_FALLBACK).slice(0, 6);

  return (
    <section
      id="updates"
      aria-labelledby="updates-heading"
      className="relative py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6">
        {/* Heading row */}
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-orange-700"
            >
              <Newspaper className="h-3.5 w-3.5" />
              Latest Updates
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="mt-4 font-display text-3xl font-extrabold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl text-balance [text-wrap:balance]"
            >
              Professional posts & insights
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.05 }}
              className="mt-4 text-base text-ink-500 sm:text-lg"
            >
              Thinking on operations, growth, AI, education and partnerships —
              published as the work evolves.
            </motion.p>
          </div>
          <motion.a
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            href="#insights"
            className="group inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-5 text-sm font-semibold text-ink-800 transition-all hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
          >
            All insights
            <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </motion.a>
        </div>

        <SectionImage
          {...SECTION_IMAGES.latestUpdates}
          sizes="(max-width: 768px) 100vw, 768px"
          className="mx-auto mt-10 max-w-3xl"
        />

        {/* Posts grid */}
        <div className="gb-grid mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((post, i) => (
            <motion.article
              key={post.id}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, delay: (i % 3) * 0.08 }}
              className="gb-card gb-card--4 group relative overflow-hidden rounded-2xl border border-blue-900/10 bg-white shadow-soft transition-all duration-300 hover:-translate-y-1.5 hover:shadow-lg"
            >
              {/* Top accent bar */}
              <div className="absolute inset-x-0 top-0 h-1 grad-momentum" aria-hidden="true" />

              {/* Meta row */}
              <div className="gb-head flex items-center justify-between gap-3 px-6 pt-6">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                    TONE_PILL.solution,
                  )}
                >
                  {post.category}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-500 dark:text-ink-600">
                  <Clock className="h-3 w-3" />
                  {post.readTime}
                </span>
              </div>

              {/* Title + excerpt */}
              <h3 className="mt-4 px-6 font-display text-lg font-bold leading-snug text-ink-950 transition-colors group-hover:text-orange-700">
                {post.title}
              </h3>
              <p className="mt-2 px-6 text-sm leading-relaxed text-ink-500 dark:text-ink-600">
                {post.excerpt}
              </p>

              {/* Footer */}
              <div className="gb-foot mt-5 px-6 pb-6">
                <div className="flex items-center justify-between border-t border-ink-100 pt-4 dark:border-blue-800/20">
                  <time
                    className="text-xs font-medium text-ink-500 dark:text-ink-600"
                    dateTime={post.date}
                  >
                    {formatDate(post.date)}
                  </time>
                  <a href="#insights" className={GB_ACTION}>
                    Read
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </a>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
