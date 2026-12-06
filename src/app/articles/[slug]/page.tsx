import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PublicPage } from "@/components/site/public-chrome";
import { serializeJsonLd } from "@/lib/json-ld";
import { SITE_NAME, SITE_URL, DEFAULT_SHARE_IMAGE, absoluteMediaUrl, shareMetadata } from "@/lib/seo/page-metadata";
import { WebsiteComments } from "@/components/community/website-comments";
import { CoverImage } from "@/components/site/cover-image";
import { REACHABLE_ARTICLE_WHERE, kindOf } from "@/lib/journal/visibility";
import { ArrowLeft, Clock, Calendar, User } from "lucide-react";

type Params = { params: Promise<{ slug: string }> };

const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  // Published and public or unlisted: a draft, an archived or a private
  // article is never described here.
  const a = await db.article.findFirst({
    where: { slug, ...REACHABLE_ARTICLE_WHERE },
    select: {
      title: true,
      summary: true,
      author: true,
      publishedAt: true,
      updatedAt: true,
      coverMedia: true,
      visibility: true,
      journalSection: true,
    },
  });
  if (!a) return { title: "Article not found", robots: NOINDEX };
  if (kindOf(a.journalSection) !== "article") {
    // A journal story lives at /journal/[slug]; that is its canonical address.
    return { title: a.title, alternates: { canonical: `/journal/${slug}` } };
  }
  return {
    title: a.title,
    description: a.summary,
    ...shareMetadata({
      title: a.title,
      description: a.summary,
      path: `/articles/${slug}`,
      image: a.coverMedia,
      type: "article",
      publishedTime: a.publishedAt,
      modifiedTime: a.updatedAt,
      authors: [a.author],
    }),
    // An unlisted article is reachable by its address but never indexed.
    robots: a.visibility === "public" ? undefined : NOINDEX,
  };
}

export default async function ArticleDetailPage({ params }: Params) {
  const { slug } = await params;
  const article = await db.article.findFirst({ where: { slug, ...REACHABLE_ARTICLE_WHERE } });
  if (!article) notFound();
  if (kindOf(article.journalSection) !== "article") {
    redirect(`/journal/${encodeURIComponent(slug)}`);
  }

  // Render body as preformatted markdown (we don't add an MDX runtime here for safety)
  const paragraphs = article.body.split(/\n\n+/);
  const articleUrl = `${SITE_URL}/articles/${article.slug}`;
  const image = absoluteMediaUrl(article.coverMedia) ?? DEFAULT_SHARE_IMAGE;

  return (
    <PublicPage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: article.title,
            description: article.summary,
            image: [image],
            author: { "@type": "Person", name: article.author, url: SITE_URL },
            publisher: {
              "@type": "Organization",
              name: SITE_NAME,
              url: SITE_URL,
              logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.svg` },
            },
            datePublished: article.publishedAt.toISOString(),
            dateModified: article.updatedAt.toISOString(),
            mainEntityOfPage: { "@type": "WebPage", "@id": articleUrl },
            articleSection: article.category.replace(/-/g, " "),
            keywords: article.tags ?? undefined,
            inLanguage: "en",
            url: articleUrl,
          }),
        }}
      />
      <article className="container mx-auto max-w-3xl px-4 py-16 sm:py-20">
        <Link href="/articles" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
          <ArrowLeft className="h-3 w-3" /> All articles
        </Link>

        <Badge variant="outline" className="mb-4">{article.category.replace(/-/g, " ")}</Badge>

        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">{article.title}</h1>
        <p className="text-xl text-muted-foreground mb-6">{article.summary}</p>

        <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground mb-10 pb-6 border-b">
          <span className="flex items-center gap-1"><User className="h-4 w-4" /> {article.author}</span>
          <span className="flex items-center gap-1"><Calendar className="h-4 w-4" /> {new Date(article.publishedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</span>
          <span className="flex items-center gap-1"><Clock className="h-4 w-4" /> {article.readingMinutes} min read</span>
        </div>

        <CoverImage src={article.coverMedia} alt={article.coverAlt || article.title} className="mb-10" />

        <div className="prose prose-lg max-w-none space-y-4">
          {paragraphs.map((p, i) => (
            <p key={i} className="text-foreground/85 leading-relaxed whitespace-pre-wrap">{p}</p>
          ))}
        </div>

        {article.visibility === "public" && <WebsiteComments contentType="article" slug={article.slug} />}

        {article.tags && (
          <div className="mt-10 pt-6 border-t">
            <h3 className="text-sm font-semibold uppercase text-muted-foreground mb-2">Tags</h3>
            <div className="flex flex-wrap gap-2">
              {article.tags.split(",").map((t) => (
                <Badge key={t} variant="outline">{t.trim()}</Badge>
              ))}
            </div>
          </div>
        )}

        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild variant="outline"><Link href="/articles">More articles</Link></Button>
          <Button asChild><Link href="/contact">Work with me</Link></Button>
        </div>
      </article>
    </PublicPage>
  );
}
