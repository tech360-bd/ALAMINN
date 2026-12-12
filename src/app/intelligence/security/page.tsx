import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";

export const metadata: Metadata = {
  title: "Security model · ALAMINN Intelligence Grid",
  description:
    "How the Intelligence Grid controls access, isolates execution and protects credentials — including the parts that are not yet in place.",
  alternates: { canonical: "/intelligence/security" },
};

export const dynamic = "force-dynamic";

const CONTROLS = [
  {
    title: "Authentication",
    detail:
      "Administration uses the site's existing session system: a signed cookie backed by a database session row that can be revoked. A revoked session stops working immediately rather than when the token expires.",
    state: "in place",
  },
  {
    title: "Authorisation",
    detail:
      "Four permissions govern the Grid: view, operate, approve and security. They are checked in the server component before markup is produced, and again in every API route against the role from the database — not from a client-supplied claim.",
    state: "in place",
  },
  {
    title: "Separation of duty",
    detail:
      "Approving a task requires a permission that operating it does not grant. The person who releases a task to execution can be different from the person who created it, and both actions are recorded against their identity.",
    state: "in place",
  },
  {
    title: "Credential handling",
    detail:
      "Provider keys are read from server-side environment configuration. They are never sent to a browser; the admin console receives a masked hint such as a prefix and length. No endpoint returns a raw key.",
    state: "in place",
  },
  {
    title: "Public surface",
    detail:
      "The public pages read a capability register and render content. They do not call a model, run a task, or expose any customer record. The single public write endpoint accepts an enquiry and returns a reference.",
    state: "in place",
  },
  {
    title: "Audit trail",
    detail:
      "Every Grid mutation writes an audit row with the actor, the action, the resource, and the previous and new state. Secrets are excluded from audit payloads by construction rather than by filtering after the fact.",
    state: "in place",
  },
  {
    title: "Tenant isolation",
    detail:
      "Tenant boundaries are enforced in the data layer, so a query for one tenant's records cannot return another's even if a route is written carelessly. No tenant is currently active, so this is untested against real data.",
    state: "enforced, not yet exercised",
  },
  {
    title: "Execution isolation",
    detail:
      "Code execution is disabled. The host provides process-level isolation but runs as a non-root user without a container runtime, so a sandbox could not enforce filesystem, network or memory boundaries. Running generated code here would mean running it with production credentials in reach.",
    state: "not available",
  },
];

export default function SecurityPage() {
  return (
    <IntelligenceShell current="/intelligence/security">
      <IntelligencePageHeader
        eyebrow="Security"
        title="What protects the platform, and what does not yet"
        lede="This page lists the controls that are in place and the one that is not. We consider an incomplete security page more useful than a complete-looking one."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <div className="space-y-3">
          {CONTROLS.map((control) => {
            const ok = control.state === "in place";
            const partial = control.state === "enforced, not yet exercised";
            return (
              <section
                key={control.title}
                className={
                  ok
                    ? "rounded-xl border border-ink-200 bg-white p-5 dark:border-blue-900/40 dark:bg-ink-900/50"
                    : partial
                      ? "rounded-xl border border-amber-300 bg-amber-50/50 p-5 dark:border-amber-800 dark:bg-amber-950/20"
                      : "rounded-xl border border-rose-300 bg-rose-50/50 p-5 dark:border-rose-800 dark:bg-rose-950/20"
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-[0.9375rem] font-bold text-ink-950 dark:text-white">{control.title}</h2>
                  <span
                    className={
                      ok
                        ? "inline-flex shrink-0 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[0.5625rem] font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : partial
                          ? "inline-flex shrink-0 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[0.5625rem] font-bold uppercase tracking-wide text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                          : "inline-flex shrink-0 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[0.5625rem] font-bold uppercase tracking-wide text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
                    }
                  >
                    {control.state}
                  </span>
                </div>
                <p className="mt-2 max-w-3xl text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                  {control.detail}
                </p>
              </section>
            );
          })}
        </div>

        <section className="mt-12 rounded-2xl border border-ink-200 bg-white p-6 dark:border-blue-900/40 dark:bg-ink-900/50">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            Data handling
          </h2>
          <div className="mt-4 space-y-3 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
            <p>
              <span className="font-semibold text-ink-950 dark:text-white">Enquiries.</span> A submitted
              enquiry stores the details you provide, a timestamped record of consent, and a hashed
              form of your IP address. The hash is used to rate-limit abuse; it is not a lookup key for
              identifying you.
            </p>
            <p>
              <span className="font-semibold text-ink-950 dark:text-white">Customer data in tasks.</span>{" "}
              Where a task processes customer data, the provider that receives it is constrained by
              policy. No private data is routed to a provider that has not been approved for it, and
              routing falls back only to providers on the approved list.
            </p>
            <p>
              <span className="font-semibold text-ink-950 dark:text-white">Retention.</span> Task
              evidence is retained so a result can be explained later. Deleting a task removes its
              record; the audit entry that it existed is retained, because an audit trail that can be
              edited is not an audit trail.
            </p>
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-rose-300 bg-rose-50 p-6 dark:border-rose-800 dark:bg-rose-950/30">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-rose-900 dark:text-rose-200">
            What is not in place, stated plainly
          </h2>
          <ul className="mt-3 space-y-2 text-[0.8125rem] leading-relaxed text-rose-900/90 dark:text-rose-200/80">
            <li>
              <strong>Code execution.</strong> Disabled. The infrastructure requirement is a container
              runtime with a non-root user, a read-only root filesystem and an egress policy. Until that
              exists, generated code does not run — including our own.
            </li>
            <li>
              <strong>Independent security assessment.</strong> None has been performed. We have not
              claimed a certification we do not hold, and we will not.
            </li>
            <li>
              <strong>Multi-tenant load.</strong> Isolation is enforced in the data layer but has not
              been run against real concurrent tenants.
            </li>
          </ul>
        </section>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/documentation"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            Architecture documentation
          </Link>
          <Link
            href="/intelligence/contact"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Ask a security question
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
