import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import { db } from "@/lib/db";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PublicPage } from "@/components/site/public-chrome";
import { PageHero } from "@/components/site/page-hero";
import { PAGE_IMAGES } from "@/lib/section-images";
import { Award, Target, Users, Bot, Database, Building2, Layers, TrendingUp } from "lucide-react";

export const metadata: Metadata = withShareCard({
  title: "Impact & Achievements",
  description: "Evidence-controlled records of operational transformations, sales systems, automation and CRM implementations.",
}, "/impact");

const CATEGORY_ICONS: Record<string, typeof Award> = {
  "operational-transformation": Target,
  "sales-workflow": TrendingUp,
  "student-journey": Users,
  "partnership-development": Building2,
  "automation-systems": Bot,
  "crm-implementation": Database,
  "team-accountability": Users,
  "platform-development": Layers,
};

export default async function ImpactPage() {
  const records = await db.impactRecord
    .findMany({
      orderBy: { date: "desc" },
      select: { id: true, category: true, challenge: true, role: true, action: true, outcome: true, evidenceStatus: true, date: true },
    })
    .catch(() => []);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <PageHero
          className="mb-12"
          eyebrow={<><Award className="h-4 w-4" /> Impact &amp; Achievements</>}
          title="Outcomes, not activity."
          description="Each record below describes a real challenge, the role I played, the action taken and the measurable outcome. Evidence is controlled — sensitive details are anonymised or summarised."
          image={PAGE_IMAGES.impactHero}
        />

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {records.map((r) => {
            const Icon = CATEGORY_ICONS[r.category] || Award;
            return (
              <Card key={r.id} className="h-full">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                      <Icon className="h-5 w-5 text-primary" />
                    </div>
                    <Badge variant="outline" className="text-label">{r.category}</Badge>
                  </div>
                  <h2 className="type-card-title font-semibold mb-3 text-ink-900 dark:text-white">{r.challenge}</h2>
                  <p className="text-supporting text-ink-700 dark:text-blue-200 mb-2">
                    <span className="text-label uppercase tracking-wider text-ink-500 dark:text-blue-300/70">Role</span>{" "}
                    {r.role}
                  </p>
                  <p className="text-supporting text-ink-700 dark:text-blue-200 mb-3">
                    <span className="text-label uppercase tracking-wider text-ink-500 dark:text-blue-300/70">Action</span>{" "}
                    {r.action}
                  </p>
                  {/* The outcome is the point of the record, so it is the one
                      accented element — same as the homepage impact cards. */}
                  <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800/30 dark:bg-emerald-900/20">
                    <span className="text-label uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Outcome</span>
                    <p className="mt-1 text-supporting text-ink-800 dark:text-ink-200">{r.outcome}</p>
                  </div>
                  <div className="flex items-center justify-between text-label text-ink-500 dark:text-blue-300/70 pt-2 border-t">
                    <span>{new Date(r.date).toLocaleDateString(undefined, { year: "numeric", month: "short" })}</span>
                    <span className="capitalize">{r.evidenceStatus.replace(/-/g, " ")}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </PublicPage>
  );
}
