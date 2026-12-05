import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import { db } from "@/lib/db";
import {
  BitBox,
  FieldRow,
  GB_CARD_SURFACE,
  GB_FOOT,
  GB_LABEL,
  GB_META,
  TONE_ICON,
  TONE_LABEL,
  TONE_PILL,
  type GridTone,
} from "@/components/site/gridbox";
import { cn } from "@/lib/utils";
import { PublicPage } from "@/components/site/public-chrome";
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
        <div className="max-w-3xl mb-12">
          <span className="inline-flex items-center gap-2 text-sm text-primary font-medium mb-4">
            <Award className="h-4 w-4" /> Impact & Achievements
          </span>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">
            Outcomes, not activity.
          </h1>
          <p className="text-lg text-muted-foreground">
            Each record below describes a real challenge, the role I played, the action taken and the
            measurable outcome. Evidence is controlled — sensitive details are anonymised or summarised.
          </p>
        </div>

        <div className="gb-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {records.map((r) => {
            const Icon = CATEGORY_ICONS[r.category] || Award;
            const evidenceTone: GridTone =
              r.evidenceStatus === "verified" ? "outcome" : "challenge";
            return (
              <article key={r.id} className={cn("gb-card gb-card--7 p-5", GB_CARD_SURFACE)}>
                <div className="gb-head flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex h-10 w-10 items-center justify-center rounded-xl",
                      TONE_ICON.solution,
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                      TONE_PILL[evidenceTone],
                    )}
                  >
                    {r.evidenceStatus}
                  </span>
                </div>
                <div className={cn("mt-4", GB_LABEL, TONE_LABEL.meta)}>
                  {r.category.replace(/-/g, " ")}
                </div>
                <BitBox tone="challenge" label="Challenge" className="mt-3">
                  <h3 className="font-semibold text-ink-900 dark:text-ink-100">{r.challenge}</h3>
                </BitBox>
                <FieldRow label="Role" className="mt-3">
                  {r.role}
                </FieldRow>
                <BitBox tone="solution" label="Action" className="mt-3">
                  {r.action}
                </BitBox>
                <BitBox
                  tone="outcome"
                  label="Outcome"
                  className="mt-3"
                  valueClassName="font-medium text-ink-800 dark:text-ink-200"
                >
                  {r.outcome}
                </BitBox>
                <div className={GB_FOOT}>
                  <span className={GB_META}>
                    {new Date(r.date).toLocaleDateString(undefined, { year: "numeric", month: "short" })}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </PublicPage>
  );
}
