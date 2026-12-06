"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Section links of the Journal. The Journal's own sections are listed
 * first; Articles and Case Studies are the existing sections of the site
 * that the Journal brings together.
 */
const LINKS = [
  { href: "/journal", label: "All" },
  { href: "/journal/life", label: "Life" },
  { href: "/journal/travel", label: "Travel" },
  { href: "/journal/family", label: "Family" },
  { href: "/insights", label: "Articles" },
  { href: "/case-studies", label: "Case Studies" },
];

export function JournalNav({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Journal sections" className={cn("flex flex-wrap gap-2 border-b pb-4", className)}>
      {LINKS.map((link) => {
        const active =
          link.href === "/journal"
            ? pathname === "/journal"
            : pathname === link.href || pathname?.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-4 py-2 text-sm font-semibold transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
