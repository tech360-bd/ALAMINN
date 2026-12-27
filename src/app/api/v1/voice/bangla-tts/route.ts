import { NextRequest, NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/auth/ratelimit";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { verifySameOrigin } from "@/lib/security/csrf";
import {
  BANGLA_VOICES,
  BanglaTtsError,
  readBanglaTtsConfig,
  synthesizeBanglaSpeech,
} from "@/lib/voice/bangla-tts";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** GET: whether the Bangla voice is configured, and which voices exist. Never returns the key. */
export async function GET() {
  return NextResponse.json(
    { configured: readBanglaTtsConfig() !== null, voices: BANGLA_VOICES },
    { headers: NO_STORE },
  );
}

/**
 * POST: { text, voice? } -> audio/mpeg. Public, so it is rate limited per IP and
 * capped in length. The client falls back to browser speech on 503 or any error.
 */
export async function POST(req: NextRequest) {
  const sameOrigin = verifySameOrigin(req.headers, { requestUrl: req.nextUrl, strict: false });
  if (!sameOrigin.ok) {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403, headers: NO_STORE });
  }
  const ip = clientIp(req);
  const perMinute = rateLimit({ key: `bangla-tts:${ip}`, limit: 20, windowMs: 60_000 });
  if (!perMinute.ok) {
    return NextResponse.json(
      { error: "Too many voice requests. Try again shortly." },
      { status: 429, headers: { ...NO_STORE, "retry-after": String(perMinute.retryAfterSec) } },
    );
  }
  const perDay = rateLimit({ key: `bangla-tts-day:${ip}`, limit: 300, windowMs: 24 * 60 * 60_000 });
  if (!perDay.ok) {
    return NextResponse.json(
      { error: "Daily voice limit reached." },
      { status: 429, headers: { ...NO_STORE, "retry-after": String(perDay.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await readBoundedJsonOrThrow(req, 4 * 1024);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE });
  }
  const input = (body ?? {}) as { text?: unknown; voice?: unknown };

  try {
    const out = await synthesizeBanglaSpeech(input);
    return new NextResponse(new Uint8Array(out.audio), {
      status: 200,
      headers: { ...NO_STORE, "content-type": out.contentType, "x-voice": out.voice },
    });
  } catch (err) {
    if (err instanceof BanglaTtsError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status, headers: NO_STORE });
    }
    return NextResponse.json({ error: "Voice unavailable", code: "upstream_error" }, { status: 502, headers: NO_STORE });
  }
}
