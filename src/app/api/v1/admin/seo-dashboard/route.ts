import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { kitAction, kitRead, kitOk, kitError, kitAudit } from "@/lib/kits/api";
import { auditHtml, safeSitePath } from "@/lib/kits/seo";
import { pinnedConfiguredRequest } from "@/lib/security/ssrf";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) { return kitRead(req, "articles.view", async () => { const [history, articles] = await Promise.all([db.seoAudit.findMany({ orderBy: { createdAt: "desc" }, take: 30 }), db.article.findMany({ select: { id: true, title: true, slug: true, summary: true, status: true, visibility: true, journalSection: true, coverMedia: true }, take: 200, orderBy: { updatedAt: "desc" } })]); return kitOk({ history, articles, siteUrl: env().siteUrl }); }); }
export async function POST(req: NextRequest) { return kitAction(req, "articles.update", z.object({ path: z.string().max(500) }), async (data, session) => {
  let path: string; try { path = safeSitePath(data.path); } catch (e) { return kitError((e as Error).message); }
  const url = new URL(path, env().siteUrl);
  try {
    const start = Date.now();
    const response = await pinnedConfiguredRequest(url.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": "Alaminn-SEO-Audit/1.0", Accept: "text/html" },
      timeoutMs: 12000,
      rejectRedirects: true,
      maxResponseBytes: 2000000,
    });
    if (response.status < 200 || response.status >= 300) return kitError(`Page returned HTTP ${response.status}. No audit was saved.`, 502);
    if (!response.contentType?.includes("text/html")) return kitError("The URL did not return an HTML page.", 422);
    const html = response.body.toString("utf8");
    const result = auditHtml(html, url.toString(), Date.now() - start);
    const row = await db.seoAudit.create({ data: { url: url.toString(), score: result.score, checks: JSON.stringify(result.checks), summary: result.summary, createdById: session.userId } });
    await kitAudit(session, "seo.audit", "SeoAudit", row.id, { path, score: row.score }); return kitOk(row, "Page audit complete.", 201);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return kitError("The page timed out after 12 seconds.", 504);
    if (e instanceof Error && "code" in e && e.code === "RESPONSE_TOO_LARGE") return kitError("Page exceeds the 2 MB audit limit.", 413);
    return kitError("Could not fetch this page. Check the configured site URL and make sure the server can reach it. Redirects are blocked for safety.", 502);
  }
}); }
