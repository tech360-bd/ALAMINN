import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { clientIp } from "@/lib/auth/ratelimit";
import { verifySameOrigin } from "@/lib/security/csrf";
export const hashSupportToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newSupportToken = () => randomBytes(32).toString("hex");
export async function visitorConversation(req: NextRequest, id: string) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  if (!/^[a-f0-9]{64}$/.test(token) || !/^[a-z0-9_-]{1,80}$/i.test(id)) return null;
  const row = await db.supportConversation.findUnique({ where: { id } });
  if (!row) return null;
  const a = Buffer.from(row.tokenHash); const b = Buffer.from(hashSupportToken(token));
  return a.length === b.length && timingSafeEqual(a, b) ? row : null;
}
export function supportRateKey(req: NextRequest) { return `support:${hashSupportToken(clientIp(req))}`; }
/**
 * Same-origin check shared by every kit route.
 *
 * `strict` must be true wherever the caller is authorized by a session
 * cookie: a request that carries no Origin, Referer or Sec-Fetch-Site at all
 * is then rejected instead of being assumed same-origin. Public endpoints that
 * authenticate with a bearer token (visitor support conversations) keep the
 * default, because non-browser clients legitimately omit those headers.
 */
export function sameOrigin(req: NextRequest, strict = false) {
  return verifySameOrigin(req.headers, { requestUrl: req.nextUrl, strict }).ok;
}
