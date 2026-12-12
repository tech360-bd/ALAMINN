import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";

export const metadata: Metadata = {
  title: "Documentation · ALAMINN Intelligence Grid",
  description:
    "Architecture, API contracts and the operating model for the Intelligence Grid, written to be reviewed rather than skimmed.",
  alternates: { canonical: "/intelligence/documentation" },
};

const TOPICS = [
  {
    id: "architecture",
    title: "Architecture",
    body: [
      "A Next.js application server hosts three things: the public site, an authenticated administration console, and the API layer that both use. Execution is server-side; nothing runs in the visitor's browser beyond rendering.",
      "The Grid's logic is deliberately separated from its transport. The lifecycle rules, capability derivation, provider selection and workforce definitions are pure modules with no framework dependency, so they are unit-tested directly rather than through HTTP.",
      "Persistence uses Prisma against the site's existing database. The Grid add seven tables and modify none, so a migration can be reverted without disturbing existing records.",
    ],
  },
  {
    id: "lifecycle",
    title: "Task lifecycle",
    body: [
      "Seven reachable states in sequence, plus five outcomes. Transitions are validated against a table, not against ad-hoc conditionals, so an illegal transition is refused with a specific error rather than attempted.",
      "The two gating states exist for a reason. APPROVAL_REQUIRED separates the intent to act from the act. VALIDATING separates a produced output from an accepted one.",
    ],
  },
  {
    id: "capabilities",
    title: "Capability status derivation",
    body: [
      "A capability's status is derived on every read from three inputs: whether a provider is configured, whether a test result exists, and how old that result is. Stored status is treated as a record of what was last observed, not as an assertion of what is true.",
      "The admin console shows drift explicitly — if the stored status disagrees with the derived one, both are shown. A status that cannot be derived from evidence is displayed as unverified rather than assumed.",
    ],
  },
  {
    id: "providers",
    title: "Provider adapters",
    body: [
      "Adapters share one interface: a completion call, a health check and declared capabilities. The router selects among them by capability, availability and a free-first policy, with circuit breakers so a failing provider is skipped rather than retried on every request.",
      "A provider is never reported reachable because a key exists. Reachability requires a response from the provider, and the test that establishes it is recorded with its outcome.",
    ],
  },
  {
    id: "approvals",
    title: "Approvals and audit",
    body: [
      "Approval is a separate permission and a separate action. Releasing a task to execution writes an approval reference, the approver's identity and a timestamp onto the task record, and emits an audit entry.",
      "Every mutation is audited with the previous and new state. The audit row is written in the same transaction as the state change wherever the database supports it, so a change cannot commit without its audit record.",
    ],
  },
  {
    id: "api",
    title: "API contract",
    body: [
      "Every administration endpoint shares one response envelope: a success flag, a human message, a data payload, metadata and an errors array. Errors carry a machine-readable code alongside the message, so a caller branches on the code rather than on the wording, and a reworded message never breaks a client.",
      "The public endpoint accepts enquiries only. A GET against it returns 405 because there is nothing on that resource a public caller may read.",
    ],
  },
  {
    id: "limits",
    title: "Known limits",
    body: [
      "Code execution is unavailable, and four of the six services listed on this site depend on capabilities that are not yet confirmed. Cost tracking and token accounting are not implemented, because they require provider-reported usage that no configured provider supplies.",
      "These limits are stated here rather than discovered later. A reader of this page should be able to tell what the system does today without asking us.",
    ],
  },
] as const;

const ENDPOINTS = [
  { method: "GET", path: "Admin · overview", note: "Provider, capability, task, workforce and sandbox state in one read." },
  { method: "GET · POST", path: "Admin · tasks", note: "List tasks with a status filter, or create one. New tasks land in PLANNED." },
  { method: "GET · PATCH", path: "Admin · task detail", note: "Read resumption state and permitted transitions, or transition and approve." },
  { method: "POST", path: "Admin · task run", note: "Attempt execution. Refuses with a stated reason when a precondition is unmet." },
  { method: "GET · POST", path: "Admin · capabilities", note: "Read the matrix, or record a test result. A status cannot be set directly." },
  { method: "GET · POST", path: "Admin · providers", note: "Read masked health, or run a real connection test." },
  { method: "POST", path: "/api/v1/intelligence/enquiries", note: "Public enquiry submission. Returns a reference." },
] as const;

export default function DocumentationPage() {
  return (
    <IntelligenceShell current="/intelligence/documentation">
      <IntelligencePageHeader
        eyebrow="Documentation"
        title="How the platform is built"
        lede="Architecture notes and API contracts, written so that a technical reader can form an opinion about the design rather than take our word for it."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
          <nav aria-label="Documentation contents" className="lg:sticky lg:top-24 lg:self-start">
            <p className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
              Contents
            </p>
            <ul className="mt-2 space-y-1">
              {TOPICS.map((topic) => (
                <li key={topic.id}>
                  <a
                    href={`#${topic.id}`}
                    className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/70 dark:hover:text-blue-300"
                  >
                    {topic.title}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="#endpoints"
                  className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/70 dark:hover:text-blue-300"
                >
                  Endpoint reference
                </a>
              </li>
            </ul>
          </nav>

          <div className="min-w-0">
            <div className="space-y-10">
              {TOPICS.map((topic) => (
                <section key={topic.id} id={topic.id} className="scroll-mt-24">
                  <h2 className="font-display text-xl font-extrabold tracking-tight text-ink-950 dark:text-white">
                    {topic.title}
                  </h2>
                  <div className="mt-3 space-y-3">
                    {topic.body.map((paragraph) => (
                      <p
                        key={paragraph.slice(0, 40)}
                        className="text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/75"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <section id="endpoints" className="mt-12 scroll-mt-24">
              <h2 className="font-display text-xl font-extrabold tracking-tight text-ink-950 dark:text-white">
                Endpoint reference
              </h2>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                Administration endpoints require an authenticated session carrying the relevant Grid
                permission; the public endpoint requires nothing but respects a rate limit. The exact
                administration paths are not published here — a public map of an internal surface is a
                gift to anyone probing it. Their behaviour is described instead.
              </p>
              <div className="mt-4 overflow-x-auto rounded-xl border border-ink-200 dark:border-blue-900/40">
                <table className="w-full text-left text-[0.8125rem]">
                  <thead className="bg-ink-50 dark:bg-blue-950/30">
                    <tr>
                      <th className="px-3 py-2 text-[0.625rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/60">
                        Method
                      </th>
                      <th className="px-3 py-2 text-[0.625rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/60">
                        Path
                      </th>
                      <th className="px-3 py-2 text-[0.625rem] font-bold uppercase tracking-wide text-ink-500 dark:text-blue-300/60">
                        Purpose
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ENDPOINTS.map((endpoint) => (
                      <tr
                        key={`${endpoint.method} ${endpoint.path}`}
                        className="border-t border-ink-200 dark:border-blue-900/30"
                      >
                        <td className="px-3 py-2">
                          <span className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.625rem] font-bold text-ink-700 dark:bg-blue-950/50 dark:text-blue-300">
                            {endpoint.method}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[0.6875rem] text-ink-900 dark:text-blue-100">
                          {endpoint.path}
                        </td>
                        <td className="px-3 py-2 text-ink-600 dark:text-blue-200/70">{endpoint.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-12 rounded-2xl border border-ink-200 bg-ink-50/60 p-6 dark:border-blue-900/40 dark:bg-ink-900/30">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
                Testing
              </h2>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                The lifecycle, capability derivation, provider selection, sandbox detection and
                workforce definitions have unit tests. The API has integration tests that include
                negative cases — an attempt to approve without the approve permission, to set a
                capability to AVAILABLE directly, or to transition a task through an illegal edge must
                fail. A test that cannot fail is not evidence, so the negative cases are the ones we
                watch.
              </p>
            </section>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/contact"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            Request access
          </Link>
          <Link
            href="/intelligence/security"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Security model
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
