import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";
import { loadPublicCapabilities } from "@/lib/grid/public-content";

export const metadata: Metadata = {
  title: "Solutions · ALAMINN Intelligence Grid",
  description:
    "Problem shapes the Intelligence Grid is built for: research at volume, document extraction, supervised drafting and monitored workflows.",
  alternates: { canonical: "/intelligence/solutions" },
};

export const dynamic = "force-dynamic";

const SOLUTIONS = [
  {
    slug: "research-at-volume",
    situation:
      "A team needs a defensible brief on a moving question, repeatedly, without hiring an analyst per question.",
    approach:
      "A research agent assembles a brief from allowlisted sources. Each claim carries its source. Inferences are marked as inferences. A human reads the brief before it leaves the building.",
    boundary:
      "The agent does not publish. It drafts; a person decides. Sources it could not fetch are listed as unfetched, not silently omitted.",
    capability: "text-generation",
  },
  {
    slug: "document-extraction",
    situation:
      "Thousands of PDFs hold facts that need to become rows in a system, and manual entry is the bottleneck.",
    approach:
      "A document agent extracts fields against a declared schema and records the page each value came from, so a reviewer can check rather than trust.",
    boundary:
      "Confidence below a threshold routes the document to a person instead of guessing. The extraction is a proposal, not a commit.",
    capability: "document-understanding",
  },
  {
    slug: "supervised-drafting",
    situation:
      "Support or sales replies are mostly repetitive, and the risk of an automated wrong answer is worse than the time saved.",
    approach:
      "A drafting agent produces a reply grounded in the customer's own record and published material. The reply enters a review queue with its citations attached.",
    boundary:
      "Nothing sends automatically. An ungrounded draft is flagged rather than sent with a disclaimer.",
    capability: "text-generation",
  },
  {
    slug: "monitored-workflows",
    situation:
      "A recurring process depends on a set of public pages, and nobody notices when one of them changes shape.",
    approach:
      "A scheduled workflow reads allowlisted sources and reports what changed, with the fetch outcome for each source recorded alongside the summary.",
    boundary:
      "A source that could not be fetched is reported as a failure, never summarised as though it had been read.",
    capability: "browser-research",
  },
  {
    slug: "media-indexing",
    situation:
      "An archive of images, audio and short video has no searchable description, and tagging it by hand is unaffordable.",
    approach:
      "A multimodal agent produces descriptions and structured metadata per item, so the archive becomes searchable without re-watching it.",
    boundary:
      "Descriptions are stored with the model that produced them and the settings used, so a later re-index can tell what changed.",
    capability: "image-understanding",
  },
  {
    slug: "internal-automation",
    situation:
      "A process is understood but nobody has scoped it, so every attempt to automate restarts from zero.",
    approach:
      "A planning agent produces a written automation proposal: triggers, steps, data touched, approval gates, irreversible actions, and what happens when a step fails.",
    boundary:
      "The output is a proposal for your engineers. It is not deployed, and it does not run against your systems.",
    capability: "text-generation",
  },
] as const;

export default async function SolutionsPage() {
  const { items } = await loadPublicCapabilities();
  const statusOf = (key: string) => items.find((item) => item.key === key)?.status ?? "NOT_CONFIGURED";

  return (
    <IntelligenceShell current="/intelligence/solutions">
      <IntelligencePageHeader
        eyebrow="Solutions"
        title="Problems, not product names"
        lede="Six situations we are built for. Each one names where the automation stops and a person takes over — because that boundary is the part that matters when something goes wrong."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <div className="space-y-4">
          {SOLUTIONS.map((solution) => {
            const status = statusOf(solution.capability);
            const ready = status === "AVAILABLE";
            return (
              <article
                key={solution.slug}
                className="rounded-2xl border border-ink-200 bg-white p-5 sm:p-6 dark:border-blue-900/40 dark:bg-ink-900/50"
              >
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="max-w-2xl font-display text-lg font-extrabold leading-snug tracking-tight text-ink-950 dark:text-white">
                    {solution.situation}
                  </h2>
                  <span
                    className={
                      ready
                        ? "inline-flex shrink-0 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[0.625rem] font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : "inline-flex shrink-0 rounded-full border border-ink-300 bg-ink-50 px-2.5 py-1 text-[0.625rem] font-bold uppercase tracking-wide text-ink-600 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200/70"
                    }
                  >
                    {ready ? "Available" : "In development"}
                  </span>
                </header>

                <dl className="mt-4 space-y-3">
                  <div>
                    <dt className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
                      Approach
                    </dt>
                    <dd className="mt-1 max-w-3xl text-[0.875rem] leading-relaxed text-ink-700 dark:text-blue-200/80">
                      {solution.approach}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-ink-200 bg-ink-50/70 px-3.5 py-2.5 dark:border-blue-900/40 dark:bg-blue-950/20">
                    <dt className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
                      Where it stops
                    </dt>
                    <dd className="mt-1 text-[0.8125rem] leading-relaxed text-ink-700 dark:text-blue-200/80">
                      {solution.boundary}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/how-it-works"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            How the execution sequence works
          </Link>
          <Link
            href="/intelligence/contact"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Describe your situation
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
