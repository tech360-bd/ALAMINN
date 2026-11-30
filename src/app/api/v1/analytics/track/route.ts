import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { clientIp, rateLimit } from "@/lib/auth/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_EVENTS = new Set([
  "page_view",
  "inquiry_submitted",
  "newsletter_signup",
  "meeting_requested",
  "resource_download",
  "cta_click",
  "scroll_depth",
  "outbound_click",
]);

const RATE_LIMIT = 30;
const RATE_WINDOW = 60_000;

// Short-TTL cache for `analytics_enabled` Setting so high-volume beacon traffic
// never hits the database for configuration checks on every request.
const ANALYTICS_ENABLED_TTL_MS = 30_000;
let analyticsEnabledCache: { enabled: boolean; expiresAt: number } | null = null;

export function invalidateAnalyticsEnabledCache(): void {
  analyticsEnabledCache = null;
}

async function isAnalyticsEnabled(): Promise<boolean> {
  const now = Date.now();
  if (analyticsEnabledCache && analyticsEnabledCache.expiresAt > now) {
    return analyticsEnabledCache.enabled;
  }
  try {
    const row = await db.setting.findUnique({
      where: { key: "analytics_enabled" },
      select: { value: true },
    });
    const enabled = row ? row.value !== "false" && row.value !== "0" : true;
    analyticsEnabledCache = { enabled, expiresAt: now + ANALYTICS_ENABLED_TTL_MS };
    return enabled;
  } catch {
    return true;
  }
}

function hashIp(req: NextRequest): string {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

function str(value: unknown, max = 256): string | null {
  if (value === null || value === undefined) return null;
  const s = typeof value === "string" ? value : String(value);
  const trimmed = s.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function serializeMeta(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  try {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
      if (typeof v === "function" || typeof v === "symbol") continue;
      clean[k] = v;
    }
    const json = JSON.stringify(clean);
    if (!json || json.length > 4096) return null;
    return json;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") {
      return new NextResponse(null, { status: 204 });
    }
    const rec = body as Record<string, unknown>;

    const eventName = str(rec.eventName, 64);
    if (!eventName || !ALLOWED_EVENTS.has(eventName)) {
      return new NextResponse(null, { status: 204 });
    }

    const ipHash = hashIp(req);
    const limited = rateLimit({
      key: `analytics:${ipHash}`,
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW,
    });
    if (!limited.ok) {
      return new NextResponse(null, { status: 429 });
    }

    if (!(await isAnalyticsEnabled())) {
      return new NextResponse(null, { status: 204 });
    }

    const utmSource = str(rec.utmSource) ?? str(rec.utm_source);
    const utmMedium = str(rec.utmMedium) ?? str(rec.utm_medium);
    const utmCampaign = str(rec.utmCampaign) ?? str(rec.utm_campaign);
    const utmContent = str(rec.utmContent) ?? str(rec.utm_content);
    const utmTerm = str(rec.utmTerm) ?? str(rec.utm_term);

    const sessionId = str(rec.sessionId, 64);
    const page = str(rec.page, 512);
    const referrer = str(rec.referrer, 512);
    const meta = serializeMeta(rec.meta);

    try {
      await db.analyticsEvent.create({
        data: {
          eventName,
          page,
          referrer,
          utmSource,
          utmMedium,
          utmCampaign,
          utmContent,
          utmTerm,
          sessionId,
          ipHash,
          meta,
        },
      });
    } catch (dbErr) {
      logger.warn("analytics.track_db_failed", {
        eventName,
        error: dbErr instanceof Error ? dbErr.message : String(dbErr),
      });
    }

    return new NextResponse(null, { status: 204 });
  } catch (err) {
    logger.warn("analytics.track_unhandled", {
      error: err instanceof Error ? err.message : String(err),
    });
    return new NextResponse(null, { status: 204 });
  }
}

export const GET = () => new NextResponse(null, { status: 204 });
export const PUT = () => new NextResponse(null, { status: 204 });
export const DELETE = () => new NextResponse(null, { status: 204 });
export const PATCH = () => new NextResponse(null, { status: 204 });
