import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PublicPage } from "@/components/site/public-chrome";
import { PageHero, PageSectionHeader } from "@/components/site/page-hero";
import { SectionImage } from "@/components/site/sections/section-primitives";
import { PAGE_IMAGES, type SectionImageData } from "@/lib/section-images";
import { ArrowUpRight, Sparkles, Building2 } from "lucide-react";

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
    color: "bg-emerald-500",
    featured: true,
  },
  {
    slug: "alo-labs",
    name: "ALO Labs",
    tagline: "Central AI workforce & technology command center",
    description:
      "The central AI command center where agents, skills and workflows live. Sister platforms request approved workflows through secure APIs; outputs return as drafts requiring human approval, and all activity is logged.",
    category: "AI",
    color: "bg-purple-500",
    featured: true,
  },
  {
    slug: "tech360",
    name: "TECH360",
    tagline: "Technology services, CRM, automation & digital transformation",
    description:
      "The technical delivery arm — websites, business systems, CRM, automation, workflow architecture and reporting dashboards. Selected client work appears as approved portfolio entries on Alaminn.info.",
    category: "Technology",
    color: "bg-blue-500",
    featured: true,
  },
];

/** The picture of each platform, in the same 3:4 frame on every card. */
const PLATFORM_IMAGES: Record<string, SectionImageData> = {
  "alo-education": PAGE_IMAGES.aloEducation,
  "alo-labs": PAGE_IMAGES.aloLabs,
  tech360: PAGE_IMAGES.tech360,
};

export default async function EcosystemPage() {
  // Pull live project records for additional context
  const projects = await db.project
    .findMany({
      where: PUBLIC_PROJECT_WHERE,
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, slug: true, category: true, shortDescription: true, status: true, featured: true },
    })
    .catch(() => []);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <PageHero
          className="mb-12"
          eyebrow={<><Sparkles className="h-4 w-4" /> Ecosystem Overview</>}
          title="One ecosystem. Focused platforms. Secure collaboration."
          description="Each platform has a focused scope. They collaborate through secure, governed integrations — with approval routing, sensitivity tagging and full audit logging. No agents are duplicated; no data crosses boundaries without consent."
          image={PAGE_IMAGES.ecosystemHero}
        />

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 mb-12">
          {ECOSYSTEM.map((e) => (
            <Card key={e.slug} className="h-full">
              <CardHeader>
                <SectionImage
                  {...PLATFORM_IMAGES[e.slug]}
                  fill
                  sizes="(max-width: 1023px) 100vw, 380px"
                  className="mb-4"
                />
                <div className={`h-2 w-12 rounded-full ${e.color} mb-3`} />
                <CardTitle className="text-xl">{e.name}</CardTitle>
                <Badge variant="outline" className="w-fit">{e.category}</Badge>
              </CardHeader>
              <CardContent>
                <p className="text-sm font-medium mb-2">{e.tagline}</p>
                <p className="text-sm text-muted-foreground">{e.description}</p>
                <Link
                  href={`/ecosystem/${e.slug}`}
                  className="inline-flex items-center gap-1 text-sm text-primary mt-4 hover:underline"
                >
                  Learn more <ArrowUpRight className="h-3 w-3" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <div>
          <PageSectionHeader
            className="mb-6"
            title={<span className="flex items-center gap-2"><Building2 className="h-6 w-6 text-primary" /> All Projects in the Ecosystem</span>}
            image={PAGE_IMAGES.ecosystemProjects}
          />
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <Link
                key={p.id}
                href={p.slug === "alo-education" || p.slug === "alo-labs-agent-hub" || p.slug === "tech360"
                  ? `/ecosystem/${p.slug === "alo-labs-agent-hub" ? "alo-labs" : p.slug}`
                  : `/projects/${p.slug}`}
                className="block"
              >
                <Card className="h-full hover:border-primary/40 transition-colors">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium">{p.name}</p>
                      {p.featured && <Badge variant="default" className="text-label">Featured</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{p.shortDescription}</p>
                    <div className="flex gap-2 mt-3">
                      <Badge variant="outline" className="text-label">{p.category}</Badge>
                      <Badge variant="secondary" className="text-label">{p.status}</Badge>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
