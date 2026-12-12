import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";
import {
  PUBLIC_STATUS_LABEL,
  PUBLIC_STATUS_TONE,
  loadPublicCapabilities,
  type PublicCapability,
} from "@/lib/grid/public-content";

export const metadata: Metadata = {
  title: "Capabilities · ALAMINN Intelligence Grid",
  description:
    "The live capability register: what the Intelligence Grid can do today, what is in development, and what is not available. Status is derived from real tests, not aspiration.",
  alternates: { canonical: "/intelligence/capabilities" },
};

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = {
  language: "Language",
  vision: "Vision",
  document: "Documents",
  audio: "Audio",
  speech: "Speech",
  video: "Video",
  research: "Research",
  structured: "Structured extraction",
  generation: "Generation",
  orchestration: "Orchestration",
};

function groupByCategory(items: PublicCapability[]): [string, PublicCapability[]][] {
  const map = new Map<string, PublicCapability[]>();
  for (const item of items) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export default async function CapabilitiesPage() {
  const { items, summary, degraded } = await loadPublicCapabilities();
  const groups = groupByCategory(items);

  return (
    <IntelligenceShell current="/intelligence/capabilities">
      <IntelligencePageHeader
        eyebrow="Capability register"
        title="What the platform can actually do"
        lede="Every capability below carries a status derived from the platform's own register. A capability is only marked Available when a provider is configured and a live test has passed. Everything else says what it is."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <div className="rounded-xl border border-ink-200 bg-ink-50/70 px-4 py-3 dark:border-blue-900/40 dark:bg-blue-950/20">
          <p className="text-[0.8125rem] leading-relaxed text-ink-700 dark:text-blue-200/80">
            <strong className="font-semibold text-ink-950 dark:text-white">
              {summary.available} of {summary.total}
            </strong>{" "}
            capabilities are confirmed available. {summary.sentence}
          </p>
        </div>

        {degraded && (
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/40">
            <p className="text-[0.8125rem] font-semibold text-amber-900 dark:text-amber-200">
              The capability register could not be read.
            </p>
            <p className="mt-1 text-[0.8125rem] text-amber-800 dark:text-amber-200/80">
              Rather than showing a cached or guessed list, this page shows nothing. An empty register is
              a truthful answer; a fabricated one is not.
            </p>
          </div>
        )}

        {!degraded && items.length === 0 && (
          <p className="mt-8 text-[0.875rem] text-ink-600 dark:text-blue-200/70">
            No capability is currently published for public display. The platform is in active
            development.
          </p>
        )}

        <div className="mt-10 space-y-12">
          {groups.map(([category, capabilities]) => (
            <section key={category}>
              <h2 className="border-b border-ink-200 pb-2 font-display text-lg font-extrabold tracking-tight text-ink-950 dark:border-blue-900/40 dark:text-white">
                {CATEGORY_LABEL[category] ?? category}
              </h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {capabilities.map((capability) => (
                  <li
                    key={capability.key}
                    className="rounded-xl border border-ink-200 bg-white p-4 dark:border-blue-900/40 dark:bg-ink-900/50"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-[0.9375rem] font-bold text-ink-950 dark:text-white">
                        {capability.label}
                      </h3>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide ${
                          PUBLIC_STATUS_TONE[capability.status] ?? PUBLIC_STATUS_TONE.NOT_CONFIGURED
                        }`}
                      >
                        {PUBLIC_STATUS_LABEL[capability.status] ?? "In development"}
                      </span>
                    </div>
                    <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                      {capability.description}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section className="mt-14 rounded-2xl border border-ink-200 bg-white p-6 dark:border-blue-900/40 dark:bg-ink-900/50">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            How a capability earns the word &ldquo;Available&rdquo;
          </h2>
          <ol className="mt-4 space-y-3">
            {[
              "A provider adapter is configured with a credential held only on the server.",
              "A real request is made against that provider — not a ping, a completion.",
              "The response is checked for the shape the capability promises.",
              "The pass is recorded with a timestamp and an operator identity.",
              "The status is re-derived on every read, so a stale pass expires rather than persisting.",
            ].map((step, index) => (
              <li key={step} className="flex gap-3 text-[0.875rem] leading-relaxed text-ink-700 dark:text-blue-200/80">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[0.625rem] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-ink-200 pt-4 text-[0.8125rem] leading-relaxed text-ink-600 dark:border-blue-900/40 dark:text-blue-200/70">
            A capability can also be downgraded by us without a code change: if a provider&rsquo;s terms
            change or a test starts failing, the derived status drops and this page follows it.
          </p>
        </section>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/services"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            See the services built on these
          </Link>
          <Link
            href="/intelligence/contact"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Ask about a specific capability
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
