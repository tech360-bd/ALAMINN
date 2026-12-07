import type { Metadata } from "next";
import Image from "next/image";
import { NativeRatioImage } from "@/components/site/native-ratio";
import Link from "next/link";
import { withShareCard } from "@/lib/seo/page-metadata";
import { PublicPage } from "@/components/site/public-chrome";
import { loadFamilyContent } from "@/lib/family/content";

/**
 * /family — the owner's family page.
 *
 * Everything on it is written by the owner in /admin/family: the page text
 * and picture, the family members and the updates. The page is kept out of
 * search engines by default and can be hidden without deleting it.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard(
  {
    title: "Family",
    description: "Family moments, milestones and updates from Al Aminn.",
    robots: { index: false, follow: false },
  },
  "/family",
);

function paragraphs(text: string) {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export default async function FamilyPage() {
  const page = await loadFamilyContent();

  if (page.visibility === "hidden") {
    return (
      <PublicPage>
        <div className="container mx-auto max-w-3xl px-4 py-24 text-center">
          <h1 className="mb-3 text-3xl font-bold tracking-tight">This page is not available</h1>
          <p className="text-muted-foreground">Please check back later.</p>
        </div>
      </PublicPage>
    );
  }

  return (
    <PublicPage>
      {/*
        The page title sits at the very top here, under the 72px fixed public
        nav, so the top padding has to clear it — at py-16 (64px) the words
        "Family" were 8px under the nav bar on phones. This is the one public
        route whose first element is an <h1>; the others open on a hero that
        starts with an eyebrow, which is why the same py-16 is fine there.
      */}
      <div
        className="container mx-auto max-w-7xl px-4 py-16 sm:py-20"
        style={{ paddingTop: "calc(var(--nav-height) + 2.5rem)" }}
      >
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
          <div className="min-w-0 lg:col-span-7">
            <h1 className="mb-4 font-display text-[clamp(2.5rem,4vw,3.75rem)] font-bold leading-[1.05] tracking-[-0.03em] text-balance">
              {page.title}
            </h1>
            {page.subtitle && (
              <p className="mb-6 text-[clamp(1.125rem,1.4vw,1.375rem)] leading-relaxed text-ink-600 dark:text-blue-200">{page.subtitle}</p>
            )}
            <div className="max-w-2xl space-y-4 text-body leading-relaxed text-ink-600 dark:text-blue-200">
              {paragraphs(page.intro).map((text, index) => (
                <p key={index}>{text}</p>
              ))}
            </div>
          </div>
          {page.heroImage && (
            <div className="lg:col-span-5">
              {/* The hero picture keeps its own proportions: a 1:1 photo in a
                  forced 4:3 frame lost a third of the group standing in it. */}
              <NativeRatioImage
                src={page.heroImage}
                alt={page.heroAlt || page.title}
                priority
                sizes="(max-width: 1023px) 100vw, 40vw"
                className="w-full overflow-hidden rounded-3xl border shadow-sm"
                maxHeight="34rem"
                unoptimized={page.heroImage.startsWith("http")}
              />
            </div>
          )}
        </div>

        {page.members.length > 0 && (
          <section className="mt-16" aria-labelledby="family-members">
            <h2 id="family-members" className="mb-8 font-display text-[clamp(1.625rem,2.2vw,2rem)] font-bold tracking-[-0.02em]">
              Family
            </h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {page.members.map((member) => (
                <article key={member.id} className="rounded-2xl border bg-card p-6 text-center">
                  {member.photoUrl && (
                    <div className="relative mx-auto mb-4 h-32 w-32 overflow-hidden rounded-full border-4 border-background shadow-md">
                      <Image
                        src={member.photoUrl}
                        alt={member.photoAlt || member.name}
                        fill
                        sizes="128px"
                        className="object-cover"
                        unoptimized={member.photoUrl.startsWith("http")}
                      />
                    </div>
                  )}
                  <h3 className="text-xl font-semibold">{member.name}</h3>
                  {member.relation && (
                    <p className="text-sm font-medium text-primary">{member.relation}</p>
                  )}
                  {member.note && (
                    <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                      {member.note}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {page.posts.length > 0 && (
          <section className="mt-16" aria-labelledby="family-updates">
            <div className="mb-8 flex flex-wrap items-baseline justify-between gap-4">
              <h2 id="family-updates" className="font-display text-[clamp(1.625rem,2.2vw,2rem)] font-bold tracking-[-0.02em]">
                Updates
              </h2>
              <Link href="/journal/family" className="text-sm font-medium text-primary hover:underline">
                Family Stories in the Journal →
              </Link>
            </div>
            <div className="grid gap-8 md:grid-cols-2">
              {page.posts.map((post) => (
                <article key={post.id} className="overflow-hidden rounded-2xl border bg-card">
                  {post.imageUrl && (
                    <NativeRatioImage
                      src={post.imageUrl}
                      alt={post.imageAlt || post.title}
                      sizes="(max-width: 767px) 100vw, 50vw"
                      className="w-full"
                      maxHeight="22rem"
                      unoptimized={post.imageUrl.startsWith("http")}
                    />
                  )}
                  <div className="p-6">
                    <time
                      dateTime={post.date}
                      className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                    >
                      {new Date(post.date).toLocaleDateString("en-GB", {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </time>
                    <h3 className="mt-1 text-2xl font-semibold">{post.title}</h3>
                    <div className="mt-3 space-y-3 leading-relaxed text-muted-foreground">
                      {paragraphs(post.body).map((text, index) => (
                        <p key={index} className="whitespace-pre-line">
                          {text}
                        </p>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </PublicPage>
  );
}
