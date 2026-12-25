import Link from "next/link";
import { PUBLIC_SECTIONS, GRID } from "@/lib/grid/public-content";

/**
 * The public Intelligence shell.
 *
 * A distinct visual identity from the admin console: light-first, editorial, and
 * deliberately calm. The product being described is infrastructure, so the page
 * avoids the stock imagery and dashboard screenshots that would imply an
 * interface a visitor cannot see.
 *
 * The section nav is a plain row of links rather than a mega-menu: eight items
 * fit, and a menu for eight items hides the one a visitor needs.
 */
export function IntelligenceShell({
  children,
  current,
}: {
  children: React.ReactNode;
  current?: string;
}) {
  return (
    <div className="min-h-screen bg-white text-ink-900 dark:bg-ink-950 dark:text-blue-50">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-blue-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-ink-200/80 bg-white/90 backdrop-blur dark:border-blue-900/40 dark:bg-ink-950/90">
        <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/intelligence" className="flex min-w-0 items-center gap-2">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-700 font-display text-sm font-bold text-white">
              AI
            </span>
            <span className="min-w-0">
              <span className="block truncate font-display text-sm font-extrabold tracking-tight text-ink-950 dark:text-white">
                Intelligence Grid
              </span>
              <span className="block truncate text-[0.625rem] font-medium uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
                {GRID.domain}
              </span>
            </span>
          </Link>

          <nav aria-label="Intelligence sections" className="flex w-full flex-wrap gap-x-4 gap-y-1 lg:ml-auto lg:w-auto">
            {PUBLIC_SECTIONS.map((section) => {
              const active = current === section.href;
              return (
                <Link
                  key={section.href}
                  href={section.href}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "text-[0.8125rem] font-semibold text-blue-700 dark:text-blue-300"
                      : "text-[0.8125rem] font-medium text-ink-600 hover:text-blue-700 dark:text-blue-200/75 dark:hover:text-blue-300"
                  }
                >
                  {section.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main id="main">{children}</main>

      <footer className="mt-16 border-t border-ink-200 bg-ink-50/60 dark:border-blue-900/40 dark:bg-ink-900/40">
        <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="font-display text-sm font-extrabold text-ink-950 dark:text-white">{GRID.name}</p>
              <p className="mt-2 max-w-xs text-[0.75rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                {GRID.tagline}
              </p>
            </div>
            <div>
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
                Platform
              </p>
              <ul className="mt-2 space-y-1">
                {PUBLIC_SECTIONS.slice(1, 5).map((section) => (
                  <li key={section.href}>
                    <Link
                      href={section.href}
                      className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/75 dark:hover:text-blue-300"
                    >
                      {section.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
                Trust
              </p>
              <ul className="mt-2 space-y-1">
                <li>
                  <Link
                    href="/intelligence/security"
                    className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/75 dark:hover:text-blue-300"
                  >
                    Security model
                  </Link>
                </li>
                <li>
                  <Link
                    href="/intelligence/documentation"
                    className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/75 dark:hover:text-blue-300"
                  >
                    Documentation
                  </Link>
                </li>
                <li>
                  <Link
                    href="/legal/privacy"
                    className="text-[0.8125rem] text-ink-600 hover:text-blue-700 dark:text-blue-200/75 dark:hover:text-blue-300"
                  >
                    Privacy
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
                Contact
              </p>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                Enquiries are reviewed by a person. There is no automated sales sequence.
              </p>
              <Link
                href="/intelligence/contact"
                className="mt-2 inline-flex h-9 items-center rounded-lg bg-blue-700 px-3 text-[0.8125rem] font-semibold text-white hover:bg-blue-800"
              >
                Start an enquiry
              </Link>
            </div>
          </div>
          <p className="mt-8 border-t border-ink-200 pt-4 text-[0.6875rem] leading-relaxed text-ink-500 dark:border-blue-900/40 dark:text-blue-300/50">
            Capability status shown on this site is read from the platform&rsquo;s own register. Where a
            capability is in development, it is listed as in development rather than described as
            available.
          </p>
        </div>
      </footer>
    </div>
  );
}

/** A consistent page header for the eight sections. */
export function IntelligencePageHeader({
  eyebrow,
  title,
  lede,
}: {
  eyebrow: string;
  title: string;
  lede: string;
}) {
  return (
    <header className="border-b border-ink-200 bg-gradient-to-b from-blue-50/70 to-white px-4 py-12 sm:px-6 sm:py-16 dark:border-blue-900/40 dark:from-blue-950/40 dark:to-ink-950">
      <div className="mx-auto w-full max-w-[1180px]">
        <p className="text-[0.6875rem] font-bold uppercase tracking-[0.18em] text-blue-700 dark:text-blue-300">
          {eyebrow}
        </p>
        <h1 className="mt-3 max-w-3xl font-display text-3xl font-extrabold tracking-tight text-ink-950 sm:text-4xl dark:text-white">
          {title}
        </h1>
        <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
          {lede}
        </p>
      </div>
    </header>
  );
}
