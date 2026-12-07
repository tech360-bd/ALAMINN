import { generateRssFeed } from "@/lib/seo/rss-feed";

export const dynamic = "force-dynamic";

/**
 * GET /feed.xml — RSS 2.0 feed of published articles and CMS posts,
 * generated live from the database. Cached for an hour at the edge.
 * A database failure answers 503 so readers retry instead of caching
 * an empty feed.
 */
export async function GET() {
  try {
    const { body } = await generateRssFeed();
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "public, max-age=3600, s-maxage=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      "[feed.xml] generation failed",
      error instanceof Error ? error.message : "unknown",
    );
    return new Response(
      "The feed is temporarily unavailable. Please retry later.\n",
      {
        status: 503,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
          "retry-after": "300",
        },
      },
    );
  }
}
