import { ArrowRight } from "lucide-react";
import { EXPERTISE_MODULES } from "@/lib/site-data";
import { SectionHeading, SectionWrap } from "./section-primitives";

/**
 * Operating model — Complexity → Clarity.
 *
 * This used to be a 3D circular node diagram crowded into the hero next
 * to a passport-style portrait. It now sits in its own dedicated section
 * further down the page as a flat, hairline grid: one accountable core
 * and the eight domains around it, each described by the solution
 * pattern already published in `EXPERTISE_MODULES`. No new claims.
 */
const DOMAINS = [
  { id: "operations", label: "Operations" },
  { id: "sales", label: "Sales" },
  { id: "education", label: "Education" },
  { id: "partnerships", label: "Partnerships" },
  { id: "ai", label: "AI" },
  { id: "crm", label: "CRM" },
  { id: "marketing", label: "Marketing" },
  // The module id is singular ("team"); the published domain label is not.
  { id: "team", label: "Teams" },
] as const;

export function OperatingModelSection() {
  const modulesById = new Map(EXPERTISE_MODULES.map((m) => [m.id, m]));

  return (
    <SectionWrap id="operating-model">
      <SectionHeading
        eyebrow="Operating Model"
        title={
          <>
            Complexity{" "}
            <ArrowRight
              className="mx-1 inline h-7 w-7 align-[-4px] text-blue-600 dark:text-blue-400"
              aria-hidden="true"
            />{" "}
            Clarity
          </>
        }
        description="One accountable core, eight connected domains. Each domain enters as a business problem and leaves as a governed, measurable system."
      />

      <figure className="rise-in mt-10 rounded-xl border border-slate-200 bg-slate-50 p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        {/* Core — flat vector centre node with hairline connectors. */}
        <div className="flex flex-col items-center">
          <p className="inline-flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
            <span
              className="h-2 w-2 rounded-full bg-blue-600"
              aria-hidden="true"
            />
            Al Aminn
            <span className="text-xs font-medium tracking-[0.14em] text-slate-400 uppercase">
              Core
            </span>
          </p>
          <span
            className="mt-4 hidden h-6 w-px bg-slate-300 sm:block dark:bg-slate-700"
            aria-hidden="true"
          />
        </div>

        <ul
          className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="The eight operating model domains around the core"
        >
          {DOMAINS.map((domain, index) => (
            <li
              key={domain.id}
              className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <p className="text-xs font-semibold tracking-[0.16em] text-blue-600 dark:text-blue-400">
                {String(index + 1).padStart(2, "0")}
              </p>
              <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-white">
                {domain.label}
              </h3>
              <p className="mt-1.5 text-sm leading-[1.6] text-slate-600 dark:text-slate-300">
                {modulesById.get(domain.id)?.solution}
              </p>
            </li>
          ))}
        </ul>

        <figcaption className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
          Operations · Sales · Education · Partnerships · AI · CRM ·
          Marketing · Teams
        </figcaption>
      </figure>
    </SectionWrap>
  );
}
