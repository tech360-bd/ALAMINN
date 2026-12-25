import type { Metadata } from "next";

import { resolveSiteUrl } from "@/lib/site-url";

/**
 * Page-level SEO helpers.
 *
 * The root layout owns the site-wide Open Graph and Twitter blocks. Next.js
 * replaces those keys wholesale when a page defines its own, so a page that
 * wants its own share card has to restate siteName, locale and an image —
 * `shareMetadata` does that in one call and also sets the page canonical.
 */

/**
 * Canonical origin — resolved from the validated environment configuration
 * (`NEXT_PUBLIC_SITE_URL`, defaulting to the production origin) instead of a
 * hardcoded production host, so staging/preview deployments emit their own
 * absolute canonicals. Also used for the absolute URLs required by JSON-LD.
 */
export const SITE_URL = resolveSiteUrl();
export const SITE_NAME = "Alaminn.info";
/** Portrait used when a page has no cover image of its own. */
export const DEFAULT_SHARE_IMAGE = `${SITE_URL}/brand/portrait.jpg`;
/** The public RSS feed, advertised as an alternate representation of the site. */
export const RSS_FEED = {
  "application/rss+xml": `${SITE_URL}/feed.xml`,
} as const;

export type ShareMetadataInput = {
  title: string;
  description: string;
  /** Site-relative path of the page, e.g. "/articles/example". */
  path: string;
  /** Stored cover image (absolute or site-relative); falls back to the portrait. */
  image?: string | null;
  type?: "website" | "article";
  publishedTime?: Date | string | null;
  modifiedTime?: Date | string | null;
  authors?: string[];
};

/**
 * Returns an absolute http(s) URL for a stored media value, or null when the
 * value is missing or not a web URL (for example a `data:` or `javascript:` URI).
 */
export function absoluteMediaUrl(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, SITE_URL);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function toIso(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Canonical + Open Graph + Twitter card for one page. */
export function shareMetadata(
  input: ShareMetadataInput,
): Pick<Metadata, "alternates" | "openGraph" | "twitter"> {
  const path = input.path.startsWith("/") ? input.path : `/${input.path}`;
  const ownImage = absoluteMediaUrl(input.image);
  const image = ownImage ?? DEFAULT_SHARE_IMAGE;
  const isArticle = input.type === "article";
  const publishedTime = toIso(input.publishedTime);
  const modifiedTime = toIso(input.modifiedTime);

  return {
    alternates: { canonical: path, types: { ...RSS_FEED } },
    openGraph: {
      title: input.title,
      description: input.description,
      url: path,
      siteName: SITE_NAME,
      type: isArticle ? "article" : "website",
      locale: "en_US",
      images: [
        ownImage
          ? { url: image, alt: input.title }
          : {
              url: image,
              width: 1280,
              height: 1280,
              alt: "Portrait of Al Aminn",
            },
      ],
      ...(isArticle && publishedTime ? { publishedTime } : {}),
      ...(isArticle && modifiedTime ? { modifiedTime } : {}),
      ...(isArticle && input.authors?.length ? { authors: input.authors } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      images: [image],
    },
  };
}

/** The page title as plain text, for share cards. */
function plainTitle(title: Metadata["title"]): string {
  if (typeof title === "string") return title;
  if (title && typeof title === "object") {
    if ("absolute" in title && typeof title.absolute === "string")
      return title.absolute;
    if ("default" in title && typeof title.default === "string")
      return title.default;
  }
  return SITE_NAME;
}

/**
 * Fills canonical, Open Graph and Twitter from a page's own title and
 * description. Without this a page inherits the root layout's homepage card.
 * Keys already present on `meta` win, so a page keeps its own alternates or
 * Open Graph block; its alternates are merged with the feed link.
 */
export function withShareCard(
  meta: Metadata,
  path: string,
  image?: string | null,
): Metadata {
  const share = shareMetadata({
    title: plainTitle(meta.title),
    description: typeof meta.description === "string" ? meta.description : "",
    path,
    image,
  });
  return {
    ...share,
    ...meta,
    alternates: { ...share.alternates, ...(meta.alternates ?? {}) },
  };
}
