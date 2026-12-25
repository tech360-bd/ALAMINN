"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Menu, X, Calendar } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  NAV_LINKS,
  SOCIAL_LINKS,
  whatsappLink,
} from "@/lib/site-data";
import { BRAND_ICONS } from "@/components/site/brand-icons";

/**
 * Navbar — stable premium executive navigation (homepage).
 *
 *   [Al Aminn → /] | About | Impact | Projects | Insights |
 *   Higher Study | Work With Me | [Schedule a Meeting]
 *
 * No "Home" item — the logo links to "/". Six meaningful destinations +
 * one primary CTA.
 *
 * Stability contract:
 *   * Fixed --nav-height (72px) — never grows/shrinks on scroll.
 *   * Fixed z-[var(--nav-z)] — never drops behind hero overlays.
 *   * Predictable gap between every nav item; CTA separated from menu.
 *   * Mobile drawer reuses the same links + CTA; nothing disappears at
 *     intermediate widths (no dropdowns here — flat 6-link structure).
 */
export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const isActive = (href: string) => {
    if (href === "/about") {
      return pathname === "/about" || pathname === "/expertise";
    }
    if (href === "/insights") {
      return pathname === "/insights" || pathname === "/articles" || pathname?.startsWith("/articles/");
    }
    if (href === "/work-with-me") {
      return pathname === "/work-with-me" || pathname === "/contact";
    }
    return pathname === href;
  };

  const openSchedule = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("alaminn:open-schedule-meeting"));
    }
  };

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-[var(--nav-z)]",
        "h-[var(--nav-height)] flex-shrink-0",
        /* Over a dark section the 80% white pane let the navy through and
           washed the nav labels out. 95% keeps the glass look while every
           label stays far above 4.5:1. */
        scrolled
          ? "border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
          : "bg-transparent",
        "transition-all duration-300"
      )}
    >
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 flex items-center justify-between h-full">
        {/* Wordmark — links to "/" (NOT #home) */}
        <Link
          href="/"
          className="group flex items-center gap-3 shrink-0"
          onClick={() => setMobileOpen(false)}
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white font-display text-[15px] font-bold leading-none text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
            A
          </span>
          <div className="leading-tight block">
            <div className="font-display text-[17px] font-bold tracking-tight text-slate-900 dark:text-white">
              Al Aminn
            </div>
            <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              Alaminn.info
            </div>
          </div>
        </Link>

        {/* Desktop nav — 6 premium links with predictable gap */}
        <nav className="hidden items-center gap-2 lg:flex h-full">
          {NAV_LINKS.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.label}
                href={link.href}
                className={cn(
                  "relative flex h-full items-center gap-1 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors focus-outline",
                  active
                    ? "text-[#0B63CE] bg-blue-50 dark:bg-slate-800 dark:text-blue-300"
                    : "text-slate-700 hover:bg-blue-50 hover:text-[#0B63CE] dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-300"
                )}
              >
                {link.href === "/about" ? "About" : link.label}
                {active && (
                  <motion.span
                    layoutId="nav-active-pill"
                    className="absolute -bottom-px left-1/2 -translate-x-1/2 h-[2px] w-[calc(100%-1rem)] rounded-full bg-blue-600"
                    transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right CTA — Schedule a Meeting (the ONE primary CTA) */}
        <div className="hidden items-center gap-2 lg:flex">
          {/* The theme control lives here, not in a floating pill at the
              bottom of the viewport. That pill sat on card copy — it covered
              up to nine text nodes in a single section — and a theme picker
              has no business floating over the page's content.
              `hidden lg:block` so the DOM holds exactly one theme control:
              this one on desktop, the drawer copy below lg. */}
          <div className="hidden lg:block">
            <ThemeToggle />
          </div>
          <Button
            size="sm"
            className="h-10 gap-1.5 rounded-lg bg-[#0F172A] px-4 text-sm font-semibold text-white focus-outline transition-colors hover:bg-[#0B63CE]"
            onClick={openSchedule}
          >
            <Calendar className="h-4 w-4" />
            Schedule a Meeting
          </Button>
        </div>

        {/* Mobile toggle */}
        <button
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white/80 text-slate-800 lg:hidden focus-outline dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      </div>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[var(--nav-z)] lg:hidden"
          >
            <div
              className="absolute inset-x-0 bottom-0 top-[var(--nav-height)] bg-ink-950/50 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 34 }}
              className="absolute right-0 top-[var(--nav-height)] h-[calc(100dvh-var(--nav-height))] w-[88%] max-w-[400px] overflow-y-auto border-l border-ink-200 bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <Link href="/" className="flex items-center gap-2" onClick={() => setMobileOpen(false)}>
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white font-display text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                    A
                  </span>
                  <div className="font-display text-sm font-extrabold text-ink-900">
                    Al Aminn
                  </div>
                </Link>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 focus-outline"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="mt-6 space-y-1">
                {NAV_LINKS.map((link) => {
                  const active = isActive(link.href);
                  return (
                    <Link
                      key={link.label}
                      href={link.href}
                      className={cn(
                        "flex items-center justify-between rounded-lg px-3 py-3 text-left text-[15px] font-semibold transition-colors focus-outline",
                        active ? "bg-blue-50 text-blue-700" : "text-ink-900 hover:bg-blue-50"
                      )}
                      onClick={() => setMobileOpen(false)}
                    >
                      {link.href === "/about" ? "About" : link.label}
                      {active && (
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      )}
                    </Link>
                  );
                })}
              </nav>

              <div className="mt-6 space-y-3 border-t border-ink-200 pt-5">
                <p className="px-3 text-xs uppercase tracking-widest text-ink-500">
                  Connect
                </p>
                <a
                  href="mailto:hello@alaminn.info"
                  className="block rounded-lg px-3 py-2 text-sm text-ink-700 hover:bg-blue-50 focus-outline"
                >
                  hello@alaminn.info
                </a>
                <div className="flex flex-wrap gap-2 px-3 pt-1">
                  {SOCIAL_LINKS.map((s) => {
                    const Icon = BRAND_ICONS[s.icon];
                    if (!Icon) return null;
                    return (
                      <a
                        key={s.label}
                        href={s.href}
                        target={s.href.startsWith("http") ? "_blank" : undefined}
                        rel={s.href.startsWith("http") ? "noopener noreferrer" : undefined}
                        aria-label={`${s.label}${s.primary ? " (verified)" : ""}`}
                        title={s.label}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 text-ink-600 transition-all focus-outline hover:scale-110 hover:text-white"
                      >
                        <Icon className="h-4 w-4" />
                      </a>
                    );
                  })}
                </div>
                <a
                  href={whatsappLink("Hi Al Aminn, I'd like to explore working together.")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mx-3 mt-1 flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] text-sm font-semibold text-white transition-colors hover:bg-[#1ebe5d] focus-outline"
                >
                  Chat on WhatsApp
                </a>
              </div>

              <div className="mt-6 space-y-4">
                <Button
                  className="h-12 w-full gap-2 rounded-lg bg-[#0F172A] text-white transition-colors hover:bg-[#0B63CE] focus-outline"
                  onClick={() => {
                    setMobileOpen(false);
                    openSchedule();
                  }}
                >
                  <Calendar className="h-4 w-4" />
                  Schedule a Meeting
                </Button>

                {/* The header's action cluster is lg+ only, so without this
                    the theme control simply did not exist on a phone. */}
                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-2 lg:hidden dark:border-slate-700">
                  <span className="pl-1 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Appearance
                  </span>
                  <ThemeToggle />
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
