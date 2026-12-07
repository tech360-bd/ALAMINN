"use client";

import Link from "next/link";
import { ArrowUpRight, Check, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/* ─────────────────────────────────────────────────────────────
   Shared card surface — every card on the site uses this so
   borders, radius, hover and focus states stay identical.
   ───────────────────────────────────────────────────────────── */
const CARD_BASE =
  "relative flex h-full flex-col rounded-xl border border-ink-200 bg-white shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-card focus-within:shadow-card dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none dark:hover:border-blue-700/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0";

const ACTION_LINK =
  "inline-flex items-center gap-1.5 text-label font-semibold text-blue-700 underline-offset-4 hover:underline dark:text-blue-300 focus-outline";

/* ───────── Stat / metric card ─────────
   `compact` keeps long values (e.g. "Evidence-led") from overflowing the
   card; `size="lead"` is for the single large figure in a hero band.
   ───────────────────────────────────────────────────────────── */
export interface StatCardProps {
  value: string | number;
  label: string;
  delta?: string;
  deltaPositive?: boolean;
  note?: string;
  compact?: boolean;
  className?: string;
}
export function StatCard({
  value,
  label,
  delta,
  deltaPositive,
  note,
  compact = false,
  className,
}: StatCardProps) {
  return (
    <Card className={cn(CARD_BASE, "justify-between p-6", className)}>
      <CardHeader className="flex flex-col items-start gap-2 p-0">
        <span className="text-eyebrow text-ink-500 dark:text-blue-300/80">{label}</span>
        <span
          className={cn(
            "break-words font-display font-bold leading-none tracking-[-0.02em] text-ink-900 dark:text-white",
            compact
              ? "text-[clamp(1.5rem,2.2vw,1.875rem)]"
              : "text-[clamp(1.875rem,2.6vw,2.375rem)]",
          )}
        >
          {value}
        </span>
        {delta && (
          <span
            className={cn(
              "text-label font-semibold",
              deltaPositive ? "text-emerald-700 dark:text-emerald-400" : "text-ink-500",
            )}
          >
            {delta}
          </span>
        )}
      </CardHeader>
      {note && (
        <CardDescription className="mt-4 text-supporting text-ink-600 dark:text-blue-200">
          {note}
        </CardDescription>
      )}
    </Card>
  );
}

/* ───────── Feature / service / expertise card ─────────
   Optional image → eyebrow → title → description → highlights → action.
   Render only what you have; nothing is forced.
   ───────────────────────────────────────────────────────────── */
export interface FeatureCardProps {
  src?: string;
  alt?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  highlights?: string[];
  action?: { label: string; href: string; external?: boolean };
  className?: string;
  dark?: boolean;
  /** Optional slot rendered above the title (e.g. an icon chip). */
  children?: React.ReactNode;
  /** Ratio for the optional image. Defaults to 16:9. */
  imageRatio?: "16/9" | "4/3" | "1/1";
}
export function FeatureCard({
  src,
  alt,
  eyebrow,
  title,
  description,
  highlights,
  action,
  className,
  dark = false,
  children,
  imageRatio = "16/9",
}: FeatureCardProps) {
  const ratio =
    imageRatio === "4/3" ? "aspect-[4/3]" : imageRatio === "1/1" ? "aspect-square" : "aspect-[16/9]";
  return (
    <Card
      className={cn(
        CARD_BASE,
        dark
          ? "border-blue-800/40 bg-ink-950 text-blue-100 dark:border-blue-800/40 dark:bg-ink-950"
          : "",
        className,
      )}
    >
      {src && (
        <div className={cn("relative w-full overflow-hidden bg-ink-100 dark:bg-blue-950", ratio)}>
          <img
            src={src}
            alt={alt ?? ""}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}
      <CardContent className="flex flex-1 flex-col p-6">
        {children && <div className="mb-4">{children}</div>}
        {eyebrow && (
          <span className="mb-2.5 text-eyebrow text-orange-700 dark:text-orange-300">
            {eyebrow}
          </span>
        )}
        <CardTitle
          className={cn(
            "mb-2 font-display text-[clamp(1.125rem,1.25vw,1.375rem)] font-semibold leading-snug tracking-[-0.01em]",
            dark ? "text-white" : "text-ink-900 dark:text-white",
          )}
        >
          {title}
        </CardTitle>
        {description && (
          <CardDescription
            className={cn(
              "text-supporting leading-relaxed",
              dark ? "text-blue-200" : "text-ink-600 dark:text-blue-200",
            )}
          >
            {description}
          </CardDescription>
        )}
        {highlights && highlights.length > 0 && (
          <ul className="mt-4 space-y-2">
            {highlights.map((h, i) => (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-2 text-supporting leading-relaxed",
                  dark ? "text-blue-200" : "text-ink-700 dark:text-blue-200",
                )}
              >
                <Check
                  className={cn(
                    "mt-1 h-3.5 w-3.5 shrink-0",
                    dark ? "text-orange-400" : "text-emerald-600 dark:text-emerald-400",
                  )}
                  aria-hidden="true"
                />
                <span className="min-w-0">{h}</span>
              </li>
            ))}
          </ul>
        )}
        {action && (
          <div className="mt-auto pt-6">
            <Link
              href={action.href}
              className={cn(ACTION_LINK, dark && "text-orange-300")}
              target={action.external ? "_blank" : undefined}
              rel={action.external ? "noopener noreferrer" : undefined}
            >
              {action.label}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              {action.external && <span className="sr-only">(opens in a new tab)</span>}
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ───────── Insight / article card ───────── */
export interface InsightCardProps {
  title: string;
  excerpt: string;
  category?: string;
  date?: string;
  readTime?: string;
  href: string;
  className?: string;
}
export function InsightCard({
  title,
  excerpt,
  category,
  date,
  readTime,
  href,
  className,
}: InsightCardProps) {
  return (
    <Card className={cn(CARD_BASE, "p-6", className)}>
      <CardContent className="flex flex-1 flex-col p-0">
        {category && (
          <span className="mb-3 inline-flex w-fit items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-eyebrow text-blue-700 dark:border-blue-800/40 dark:bg-blue-900/30 dark:text-blue-300">
            {category}
          </span>
        )}
        <CardTitle className="mb-2 line-clamp-2 font-display text-[clamp(1.125rem,1.25vw,1.375rem)] font-semibold leading-snug text-ink-900 dark:text-white">
          {title}
        </CardTitle>
        <CardDescription className="mb-5 line-clamp-3 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
          {excerpt}
        </CardDescription>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-ink-100 pt-4 text-label font-medium text-ink-500 dark:border-blue-800/30 dark:text-blue-300">
          <span className="flex items-center gap-1.5">
            {date && <time>{date}</time>}
            {readTime && date && <span aria-hidden="true">·</span>}
            {readTime && <span>{readTime}</span>}
          </span>
          <Link href={href} className={ACTION_LINK}>
            Read
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

/* ───────── Partner card ───────── */
export interface PartnerCardProps {
  name: string;
  role?: string;
  description?: string;
  status?: "active" | "planned";
  relation?: string;
  featured?: boolean;
  href?: string;
  className?: string;
}
export function PartnerCard({
  name,
  role,
  description,
  status,
  relation,
  featured = false,
  href,
  className,
}: PartnerCardProps) {
  return (
    <Card
      className={cn(
        CARD_BASE,
        "p-6",
        featured && "border-orange-200 bg-orange-50/50 dark:border-orange-700/40 dark:bg-orange-950/20",
        className,
      )}
    >
      <CardContent className="flex flex-1 flex-col p-0">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "mt-1 inline-flex h-2.5 w-2.5 shrink-0 rounded-full",
              featured ? "bg-orange-600" : "bg-blue-600",
            )}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <CardTitle className="font-display text-[clamp(1.0625rem,1.15vw,1.25rem)] font-semibold leading-snug text-ink-900 dark:text-white">
              {name}
            </CardTitle>
            {role && (
              <span className="mt-1 block text-label font-semibold text-blue-700 dark:text-blue-300">
                {role}
              </span>
            )}
            {description && (
              <CardDescription className="mt-2 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                {description}
              </CardDescription>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {relation && (
                <span className="inline-flex items-center gap-1.5 text-label text-ink-500 dark:text-blue-300">
                  <Minus className="h-3 w-3" aria-hidden="true" />
                  {relation}
                </span>
              )}
              {status && (
                <Badge variant={status === "active" ? "default" : "secondary"}>
                  {status === "active" ? "Active" : "Planned"}
                </Badge>
              )}
            </div>
          </div>
        </div>
        {href && (
          <div className="mt-auto pt-5">
            <Link href={href} className={ACTION_LINK}>
              Explore
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ───────── CTA panel ───────── */
export interface CtaPanelProps {
  eyebrow?: string;
  title: string;
  description?: string;
  primary?: { label: string; href: string };
  secondary?: { label: string; href: string };
  dark?: boolean;
  className?: string;
}
export function CtaPanel({
  eyebrow,
  title,
  description,
  primary,
  secondary,
  dark = false,
  className,
}: CtaPanelProps) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-2xl border p-8 md:p-12",
        dark
          ? "border-blue-800/40 bg-ink-950 text-blue-100"
          : "border-ink-200 bg-ink-50 text-ink-900 dark:border-blue-800/30 dark:bg-blue-950/30",
        className,
      )}
    >
      {eyebrow && (
        <span
          className={cn(
            "mb-4 block text-eyebrow",
            dark ? "text-orange-300" : "text-orange-700 dark:text-orange-300",
          )}
        >
          {eyebrow}
        </span>
      )}
      <h2
        className={cn(
          "mb-3 max-w-3xl font-display text-[clamp(1.75rem,2.6vw,2.5rem)] font-bold leading-tight tracking-[-0.025em]",
          dark ? "text-white" : "text-ink-900 dark:text-white",
        )}
      >
        {title}
      </h2>
      {description && (
        <p
          className={cn(
            "mb-8 max-w-2xl text-body leading-relaxed",
            dark ? "text-blue-200" : "text-ink-600 dark:text-blue-200",
          )}
        >
          {description}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {primary && (
          <Link
            href={primary.href}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-600 px-6 text-sm font-semibold text-white shadow-orange transition-colors hover:bg-orange-700 focus-outline"
          >
            {primary.label}
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
        {secondary && (
          <Link
            href={secondary.href}
            className={cn(
              "inline-flex h-12 items-center justify-center gap-2 rounded-xl border px-6 text-sm font-semibold transition-colors focus-outline",
              dark
                ? "border-blue-700/60 bg-transparent text-blue-100 hover:border-blue-500 hover:bg-blue-900/40"
                : "border-ink-300 bg-white text-ink-800 hover:border-ink-400 hover:bg-ink-50 dark:border-blue-700/50 dark:bg-transparent dark:text-blue-100",
            )}
          >
            {secondary.label}
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  );
}

/* ───────── Image / text block ───────── */
export interface ImageTextBlockProps {
  src: string;
  alt: string;
  eyebrow?: string;
  title: string;
  description?: string;
  imageSide?: "left" | "right";
  className?: string;
  children?: React.ReactNode;
}
export function ImageTextBlock({
  src,
  alt,
  eyebrow,
  title,
  description,
  imageSide = "right",
  className,
  children,
}: ImageTextBlockProps) {
  return (
    <section className={cn("relative", className)}>
      <div
        className={cn(
          "grid items-center gap-8 lg:grid-cols-12 lg:gap-14",
          imageSide === "left" && "lg:[&>*:first-child]:order-2",
        )}
      >
        <div className="min-w-0 lg:col-span-7">
          {eyebrow && (
            <span className="mb-4 block text-eyebrow text-orange-700 dark:text-orange-300">
              {eyebrow}
            </span>
          )}
          <h2 className="mb-4 font-display text-[clamp(1.75rem,2.8vw,2.5rem)] font-bold leading-tight tracking-[-0.025em] text-ink-900 dark:text-white">
            {title}
          </h2>
          {description && (
            <p className="max-w-xl text-body leading-relaxed text-ink-600 text-pretty dark:text-blue-200">
              {description}
            </p>
          )}
          {children}
        </div>
        <div className="lg:col-span-5">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-ink-200 bg-ink-100 dark:border-blue-800/30 dark:bg-blue-950">
            <img
              src={src}
              alt={alt}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
