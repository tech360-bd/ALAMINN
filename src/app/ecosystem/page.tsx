import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import {
  GB_ACTION,
  GB_CARD_SURFACE,
  TONE_PILL,
} from "@/components/site/gridbox";
import { cn } from "@/lib/utils";
import { PublicPage } from "@/components/site/public-chrome";
import { ArrowUpRight, Sparkles, Building2 } from "lucide-react";

const PILL =
  "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider";

export const metadata: Metadata = withShareCard({
  title: "Ecosystem",
  description:
    "A connected ecosystem of platforms: ALO Education, ALO Labs, TECH360, English AI, ICLA Global Academy and Alaminn.info.",
}, "/ecosystem");

const ECOSYSTEM = [
  {
    slug: "alo-education",
    name: "ALO Education",
    tagline: "International student consultancy & education service platform",
    description:
      "The dedicated student-services platform handling the complete international education journey — from counselling and university selection to applications, scholarships, CAS, visa support and application tracking.",
    category: "Education",
    featured: true,
  },
  {
    slug: "alo-labs",
    name: "ALO Labs",
    tagline: "Central AI workforce & technology command center",
    description:
      "The central AI command center where agents, skills and workflows live. Sister platforms request approved workflows through secure APIs; outputs return as drafts requiring human approval, and all activity is logged.",
    category: "AI",
    featured: true,
  },
  {
    slug: "tech360",
    name: "TECH360",
    tagline: "Technology services, CRM, automation & digital transformation",
    description:
      "The technical delivery arm — websites, business systems, CRM, automation, workflow architecture and reporting dashboards. Selected client work appears as approved portfolio entries on Alaminn.info.",
    category: "Technology",
    featured: true,
  },
];

export default async function EcosystemPage() {
  // Pull live project records for additional context
  const projects = await db.project
    .findMany({
      where: { visibility: "public" },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, slug: true, category: true, shortDescription: true, status: true, featured: true },
    })
    .catch(() => []);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <div className="max-w-3xl mb-12">
          <span className="inline-flex items-center gap-2 text-sm text-primary font-medium mb-4">
            <Sparkles className="h-4 w-4" /> Ecosystem Overview
          </span>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">
            One ecosystem. Focused platforms. Secure collaboration.
          </h1>
          <p className="text-lg text-muted-foreground">
            Each platform has a focused scope. They collaborate through secure, governed integrations —
            with approval routing, sensitivity tagging and full audit logging. No agents are duplicated;
            no data crosses boundaries without consent.
          </p>
        </div>

        <div className="gb-grid grid lg:grid-cols-3 gap-4 mb-12">
          {ECOSYSTEM.map((e) => (
            <article key={e.slug} className={cn("gb-card gb-card--5 group p-5", GB_CARD_SURFACE)}>
              <div className="gb-head flex items-center justify-between gap-2">
                <span className="h-2 w-12 rounded-full bg-blue-600" aria-hidden="true" />
                <span className={cn(PILL, TONE_PILL.solution)}>{e.category}</span>
              </div>
              <h3 className="mt-3 font-display text-xl font-bold leading-snug text-ink-900">
                {e.name}
              </h3>
              <p className="mt-1 text-sm font-medium leading-relaxed text-ink-700 dark:text-ink-200">
                {e.tagline}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-ink-600">{e.description}</p>
              <Link href={`/ecosystem/${e.slug}`} className={cn("gb-foot mt-4", GB_ACTION)}>
                Learn more <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </article>
          ))}
        </div>

        <div>
          <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
            <Building2 className="h-6 w-6 text-primary" /> All Projects in the Ecosystem
          </h2>
          <div className="gb-grid grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <Link
                key={p.id}
                href={p.slug === "alo-education" || p.slug === "alo-labs-agent-hub" || p.slug === "tech360"
                  ? `/ecosystem/${p.slug === "alo-labs-agent-hub" ? "alo-labs" : p.slug}`
                  : `/projects/${p.slug}`}
                className={cn("gb-card gb-card--3 group block p-4", GB_CARD_SURFACE)}
              >
                <div className="gb-head flex items-start justify-between gap-2">
                  <p className="font-medium text-ink-900">{p.name}</p>
                  {p.featured && (
                    <span className={cn(PILL, TONE_PILL.challenge)}>Featured</span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-600 line-clamp-2">
                  {p.shortDescription}
                </p>
                <div className="gb-foot mt-3 flex gap-2">
                  <span className={cn(PILL, TONE_PILL.solution)}>{p.category}</span>
                  <span className={cn(PILL, TONE_PILL.meta)}>{p.status}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
