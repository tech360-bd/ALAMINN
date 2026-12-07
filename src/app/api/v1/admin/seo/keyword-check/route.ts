import type { NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { auditHtml, safeSitePath } from "@/lib/kits/seo";
import { KEYWORD_MAX_CHARS, checkKeyword } from "@/lib/seo/keyword-check";

export const dynamic = "force-dynamic";

const schema = z.object({
  path: z.string().max(500),
  keyword: z.string().max(KEYWORD_MAX_CHARS + 20),
});

const MAX_HTML_BYTES = 2_000_000;

/**
 * POST /api/v1/admin/seo/keyword-check — fetch one public page of this
 * site and report where a target phrase appears (title, description, H1,
 * opening words, URL, subheadings, occurrence rate) next to the standard
 * on-page audit. Read-only; nothing is stored.
 */
export async function POST(req: NextRequest) {
  return kitAction(req, "articles.view", schema, async (data) => {
    let path: string;
    try {
      path = safeSitePath(data.path);
    } catch (e) {
      return kitError((e as Error).message);
    }
    const url = new URL(path, env().siteUrl);
    try {
      const start = Date.now();
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: {
          "User-Agent": "Alaminn-SEO-Keyword-Check/1.0",
          Accept: "text/html",
        },
        cache: "no-store",
      });
      if (!response.ok)
        return kitError(`Page returned HTTP ${response.status}.`, 502);
      if (!response.headers.get("content-type")?.includes("text/html")) {
        return kitError("The URL did not return an HTML page.", 422);
      }
      const reader = response.body?.getReader();
      if (!reader) return kitError("Empty response.", 502);
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_HTML_BYTES) {
          await reader.cancel();
          return kitError("Page exceeds the 2 MB check limit.", 413);
        }
        chunks.push(value);
      }
      const html = new TextDecoder().decode(Buffer.concat(chunks));

      let keyword;
      try {
        keyword = checkKeyword(html, path, data.keyword);
      } catch (e) {
        return kitError((e as Error).message, 422);
      }
      const onPage = auditHtml(html, url.toString(), Date.now() - start);
      return kitOk(
        { path, url: url.toString(), keyword, onPage },
        "Keyword check complete.",
      );
    } catch (e) {
      if (
        e instanceof Error &&
        (e.name === "TimeoutError" || e.name === "AbortError")
      ) {
        return kitError("The page timed out after 12 seconds.", 504);
      }
      return kitError(
        "Could not fetch this page. Check the configured site URL and make sure the server can reach it. Redirects are blocked for safety.",
        502,
      );
    }
  });
}
