import { cn } from "@/lib/utils";

const CAPABILITIES = [
  "Business Operations",
  "Sales & Growth",
  "Education & International Partnerships",
  "CRM & Client Management",
  "AI & Automation",
  "Marketing & Digital Strategy",
  "Technology & Product Development",
  "Team & Workflow Management",
] as const;

const ICONS = ["01", "02", "03", "04", "05", "06", "07", "08"];

export function ExpertiseArchitecture({
  className,
  dark = false,
}: {
  className?: string;
  dark?: boolean;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border p-5 sm:p-6",
        dark
          ? "border-blue-800/30 bg-blue-950/30"
          : "border-ink-200 bg-gradient-to-br from-white via-blue-50/50 to-orange-50/30",
        className,
      )}
      role="img"
      aria-label="Eight capability architecture: Business Operations, Sales and Growth, Education and International Partnerships, CRM and Client Management, AI and Automation, Marketing and Digital Strategy, Technology and Product Development, and Team and Workflow Management"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className={cn("text-label font-semibold uppercase tracking-[0.16em]", dark ? "text-orange-300" : "text-orange-700")}>
            Capability Architecture
          </p>
          <p className={cn("mt-1 font-display text-base font-bold sm:text-lg", dark ? "text-white" : "text-ink-950")}>
            Eight connected capability areas
          </p>
        </div>
        <span className={cn("hidden rounded-full px-3 py-1 text-xs font-semibold sm:inline-flex", dark ? "bg-white/10 text-blue-100" : "bg-blue-50 text-blue-700 ring-1 ring-blue-100")}>
          8 modules
        </span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {CAPABILITIES.map((name, index) => (
          <div
            key={name}
            className={cn(
              "flex items-start gap-3 rounded-xl border px-3 py-3",
              dark ? "border-white/10 bg-white/5" : "border-ink-100 bg-white/90",
            )}
          >
            <span
              className={cn(
                "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-label font-bold",
                index % 2 === 0
                  ? "bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-900/40 dark:text-blue-200 dark:ring-blue-800/40"
                  : "bg-orange-50 text-orange-700 ring-1 ring-orange-100 dark:bg-orange-900/30 dark:text-orange-300 dark:ring-orange-800/40",
              )}
            >
              {ICONS[index]}
            </span>
            <span className={cn("text-sm font-semibold leading-snug", dark ? "text-blue-50" : "text-ink-800")}>
              {name}
            </span>
          </div>
        ))}
      </div>

      <div className={cn("mt-4 rounded-xl px-4 py-3 text-xs leading-relaxed", dark ? "bg-white/5 text-blue-200" : "bg-ink-950/[0.03] text-ink-600")}>
        <span className={cn("font-semibold", dark ? "text-white" : "text-ink-900")}>Connected system: </span>
        strategy, delivery, communication, and accountability aligned across every capability area.
      </div>
    </div>
  );
}
