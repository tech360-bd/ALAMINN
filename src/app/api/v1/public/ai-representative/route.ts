import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { verifySameOrigin } from "@/lib/security/csrf";
import {
  createVoiceAvatarSession,
  handlePublicRepresentativeTurn,
  terminateVoiceAvatarSession,
} from "@/lib/personal-intelligence/voice-avatar-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VOICE_VISITOR_COOKIE = "alo_voice_visitor";

// Separate rate limit buckets: chat turns vs session creation/termination.
const publicRepLimiter = createRateLimiter({
  limit: 24,
  windowMs: 10 * 60_000,
  maxKeys: 5_000,
});

const startSessionLimiter = createRateLimiter({
  limit: 10,
  windowMs: 10 * 60_000,
  maxKeys: 5_000,
});

function readVoiceVisitorToken(req: NextRequest): string | null {
  const cookie = req.cookies.get(VOICE_VISITOR_COOKIE)?.value;
  if (cookie && /^[A-Za-z0-9_-]{24,128}$/.test(cookie)) return cookie;
  return null;
}

function voiceCookieHeader(token: string): string {
  return `${VOICE_VISITOR_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=3600${
    process.env.NODE_ENV === "production" ? "; Secure" : ""
  }`;
}

const ChatActionSchema = z.object({
  action: z.literal("chat").default("chat"),
  message: z.string().trim().min(1).max(1_800),
  languagePref: z.enum(["bn", "en", "bn-en"]).optional(),
});

const StartSessionSchema = z.object({
  action: z.literal("start_session"),
  requestedMode: z.enum(["avatar_sandbox", "voice_only", "text_only"]).default("voice_only"),
  languagePref: z.enum(["bn", "en", "bn-en"]).optional(),
  micConsentVerified: z.boolean(),
  consentNote: z.string().max(300).optional(),
});

const EndSessionSchema = z.object({
  action: z.literal("end_session"),
  sessionId: z.string().trim().min(1).max(191),
});

export async function GET() {
  return NextResponse.json(
    {
      success: true,
      data: {
        identity: "Al Aminn AI Representative (Automated Virtual Assistant — Not the Human Owner)",
        trustBoundary: "public_visitor",
        allowedKnowledgeCollections: ["public"],
        privateMemoryAccess: false,
        privateToolsAccess: false,
        audioRetentionDefault: "ephemeral_no_audio",
        supportedLanguages: ["bn", "en", "bn-en"],
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const sameOrigin = verifySameOrigin(req.headers, { requestUrl: req.nextUrl, strict: false });
  if (!sameOrigin.ok) {
    return NextResponse.json(
      { success: false, message: "Cross-origin requests are not allowed.", errors: ["cross_origin"] },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = rateLimitKey(req);

  let raw: Record<string, unknown>;
  try {
    raw = (await readBoundedJsonOrThrow(req, 32 * 1024)) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid or oversized JSON payload.", errors: ["invalid_json"] },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const action = typeof raw?.action === "string" ? raw.action : "chat";

  if (action === "start_session") {
    const startRl = startSessionLimiter.consume(ip);
    if (!startRl.allowed) {
      const retrySec = Math.max(1, Math.ceil((startRl.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { success: false, message: "Too many voice session requests.", errors: ["rate_limited"] },
        { status: 429, headers: { "Retry-After": String(retrySec), "Cache-Control": "no-store" } }
      );
    }

    const parsed = StartSessionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues[0]?.message || "Invalid session request.",
          errors: ["invalid_session_request"],
        },
        { status: 400 }
      );
    }
    const existingToken = readVoiceVisitorToken(req);
    const visitorToken = existingToken ?? randomBytes(32).toString("base64url");
    try {
      const session = await createVoiceAvatarSession({
        trustBoundary: "public_visitor",
        userId: null,
        visitorToken,
        visitorIp: ip,
        requestedMode: parsed.data.requestedMode,
        languagePref: parsed.data.languagePref,
        micConsentVerified: parsed.data.micConsentVerified,
        consentNote: parsed.data.consentNote,
      });
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (!existingToken) headers["Set-Cookie"] = voiceCookieHeader(visitorToken);
      return NextResponse.json({ success: true, data: { session } }, { status: 201, headers });
    } catch (e) {
      const code = (e as { code?: string })?.code || "session_rejected";
      return NextResponse.json(
        {
          success: false,
          message: e instanceof Error ? e.message : "Could not start voice/avatar session.",
          errors: [code],
        },
        { status: code === "MIC_CONSENT_REQUIRED" ? 403 : 400 }
      );
    }
  }

  if (action === "end_session") {
    const rl = publicRepLimiter.consume(ip);
    if (!rl.allowed) {
      const retrySec = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { success: false, message: "Rate limit exceeded.", errors: ["rate_limited"] },
        { status: 429, headers: { "Retry-After": String(retrySec), "Cache-Control": "no-store" } }
      );
    }
    const parsed = EndSessionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Invalid sessionId.", errors: ["invalid_session_id"] },
        { status: 400 }
      );
    }
    const visitorToken = readVoiceVisitorToken(req);
    const ended = visitorToken
      ? await terminateVoiceAvatarSession(parsed.data.sessionId, {
          trustBoundary: "public_visitor",
          visitorToken,
        })
      : false;
    return NextResponse.json(
      { success: true, data: { ended } },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rl = publicRepLimiter.consume(ip);
  if (!rl.allowed) {
    const retrySec = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      {
        success: false,
        message: "Rate limit exceeded. Please wait before sending more messages.",
        errors: ["rate_limited"],
      },
      { status: 429, headers: { "Retry-After": String(retrySec), "Cache-Control": "no-store" } }
    );
  }

  const parsedChat = ChatActionSchema.safeParse({ ...raw, action: "chat" });
  if (!parsedChat.success) {
    return NextResponse.json(
      {
        success: false,
        message: parsedChat.error.issues[0]?.message || "Message is required.",
        errors: ["invalid_message"],
      },
      { status: 400 }
    );
  }

  try {
    const response = await handlePublicRepresentativeTurn({
      message: parsedChat.data.message,
      languagePref: parsedChat.data.languagePref,
    });
    return NextResponse.json(
      { success: true, data: response },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const code = (error as { code?: string })?.code;
    return NextResponse.json(
      {
        success: false,
        message: code === "EMERGENCY_STOP_ACTIVE" ? "Emergency Execution Stop is active." : "The public representative is unavailable.",
        errors: [code ?? "representative_unavailable"],
      },
      { status: code === "EMERGENCY_STOP_ACTIVE" ? 423 : 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
