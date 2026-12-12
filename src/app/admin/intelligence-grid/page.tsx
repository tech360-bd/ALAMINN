import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { IntelligenceGridConsole } from "@/components/admin/intelligence-grid/console";

/**
 * `/admin/intelligence-grid` — the Executive Command Centre.
 *
 * One route, twenty-two panels, one read. Splitting this across twenty-two routes
 * would multiply the permission checks and give twenty-two places for one to be
 * forgotten; a single authenticated surface with a single gate is easier to
 * reason about and harder to get wrong.
 *
 * The server component checks the permission before any client bundle that could
 * call the APIs is produced, so an unauthorised visitor gets markup rather than a
 * spinner that fetches and then 403s.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Intelligence Grid · Command Center · Admin",
  robots: { index: false, follow: false },
};

export default async function IntelligenceGridPage() {
  const session = await getSession();
  if (!session) redirect("/admin/login?next=%2Fadmin%2Fintelligence-grid");

  const role = session.role;

  if (!hasPermission(role, "intelligence_grid.view")) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-ink-950 dark:text-white">Not available</h1>
        <p className="mt-3 text-sm text-ink-600 dark:text-blue-200/80">
          Your role does not include access to the Intelligence Grid. Ask an owner if you believe this
          is a mistake.
        </p>
        <Link
          href="/admin"
          className="mt-6 inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Back to the dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6">
        <nav aria-label="Breadcrumb" className="text-xs font-medium text-ink-500 dark:text-blue-300/70">
          <Link href="/admin" className="hover:text-blue-700 dark:hover:text-blue-200">
            Executive Overview
          </Link>
          <span aria-hidden="true" className="mx-2">
            /
          </span>
          <span>Platform Management</span>
          <span aria-hidden="true" className="mx-2">
            /
          </span>
          <span className="text-ink-700 dark:text-blue-200">Intelligence Grid</span>
        </nav>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 dark:text-white">
              ALAMINN Intelligence Grid
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-600 dark:text-blue-200/80">
              One intelligence infrastructure. Many capabilities. Human-controlled execution. Every
              panel below reads live state; where state cannot be known, it says so instead of
              showing a green tick.
            </p>
          </div>
          <Link
            href="/intelligence"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-300 bg-white px-3 text-sm font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            View public section
          </Link>
        </div>
      </header>

      <IntelligenceGridConsole
        role={role}
        mayOperate={hasPermission(role, "intelligence_grid.operate")}
        mayApprove={hasPermission(role, "intelligence_grid.approve")}
        maySecurity={hasPermission(role, "intelligence_grid.security")}
      />
    </div>
  );
}
