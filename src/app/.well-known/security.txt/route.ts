import type { NextRequest } from "next/server";
import { siteUrlPath } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * GET /.well-known/security.txt — vulnerability disclosure (RFC 9116).
 * Contact points at the public contact page; never publish personal emails here.
 */
export async function GET(_req?: NextRequest) {
  const expires = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const body = [
    `Contact: ${siteUrlPath("/contact")}`,
    `Expires: ${expires}`,
    "Preferred-Languages: en, bn",
    `Canonical: ${siteUrlPath("/.well-known/security.txt")}`,
    "",
  ].join("\n");
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}
