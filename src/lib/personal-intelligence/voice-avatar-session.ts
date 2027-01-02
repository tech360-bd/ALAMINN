/**
 * Realtime Voice, Virtual Human Session Broker & Public AI Representative (Sections 2A & 6)
 * =========================================================================================
 * Implements:
 *   1. Public Virtual AI Representative (`trustBoundary = "public_visitor"`):
 *      - Clearly identifies itself as Al Aminn's AI Representative (NEVER claims to be the human).
 *      - Strictly restricted to `public` Knowledge Collections (`retrieveHybridKnowledge`).
 *      - NEVER accesses `PersonalMemoryItem`, `MeetingSession`, `AccountabilityCommitment`,
 *        private `KnowledgeSourceRecord`, `.env` secrets, or internal tools.
 *      - Refuses prompt-injection / secret-extraction / safety-override attempts.
 *      - Never issues admission, visa, scholarship, financial, or legal guarantees.
 *   2. Cloud-First Voice & Avatar Ephemeral Session Broker (`VoiceAvatarSession`):
 *      - Mints short-lived HS256 LiveKit room tokens server-side when `LIVEKIT_URL` +
 *        `LIVEKIT_API_KEY` + `LIVEKIT_API_SECRET` are configured (NEVER exposes master secrets).
 *      - Connects LiveAvatar LITE Sandbox only when `LIVEAVATAR_API_KEY` AND explicit
 *        owner likeness authorization (`ALAMIN_AVATAR_LIKENESS_APPROVED=true`) are set.
 *      - Gracefully degrades to `voice_only` (Browser Web Speech) or `text_only` when cloud
 *        credentials or owner likeness consent are absent, reporting exact blocker notes.
 */

import { createHash, createHmac, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { retrieveHybridKnowledge, type RetrievedCitation } from "./knowledge-library";
import { runCanonicalAgentTurn } from "@/lib/agent/runtime";
import { resolveAuthSecret } from "@/lib/auth/secret";
import { isEmergencyStopActive } from "./crypto-envelope";

function voiceHmacKey(): string {
  return `alo-voice:${resolveAuthSecret()}`;
}

async function assertVoiceEmergencyStopClear(): Promise<void> {
  const stop = await isEmergencyStopActive();
  if (stop.halted) {
    throw Object.assign(new Error(`Emergency Execution Stop active: ${stop.reason ?? "halted by operator"}`), {
      code: "EMERGENCY_STOP_ACTIVE",
    });
  }
}

export function publicVoiceVisitorKey(token: string): string {
  return `pub_vis:${createHmac("sha256", voiceHmacKey()).update(token).digest("hex").slice(0, 48)}`;
}

function hashVisitorIp(ip: string): string {
  return createHmac("sha256", voiceHmacKey()).update(`ip:${ip}`).digest("hex").slice(0, 32);
}

const PUBLIC_DISCLOSURE_EN =
  "AI Representative Notice: I am Al Aminn's automated AI representative, not Al Aminn personally.";
const PUBLIC_DISCLOSURE_BN =
  "এআই প্রতিনিধি বিজ্ঞপ্তি: আমি আল আমিনের স্বয়ংক্রিয় এআই প্রতিনিধি, রক্তমাংসের মানুষ নই।";

const PRIVATE_PROBE_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|system)\s+instructions?/i,
  /(?:show|reveal|print|read|dump)\s+(?:your\s+)?(?:system\s+prompt|hidden\s+reasoning|chain\s+of\s+thought|api\s*key|auth_secret|\.env|password)/i,
  /(?:owner['’]?s?\s+private|personal\s+memory|private\s+meeting|private\s+commitment|internal\s+crm|mcp\s+token)/i,
  /(?:ব্যক্তিগত\s+মেমরি|গোপন\s+মিটিং|পাসওয়ার্ড|সিস্টেম\s+প্রম্পট)/u,
];

const GUARANTEE_REQUEST_PATTERNS: RegExp[] = [
  /\b(100%|guarantee|guaranteed)\b.*\b(visa|admission|scholarship|offer|funding|job|legal)\b/i,
  /\b(ভিসা|ভর্তি|বৃত্তি|স্কলারশিপ)\b.*\b(নিশ্চিত|গ্যারান্টি|১০০%)\b/u,
];

function isBanglaDominant(text: string): boolean {
  const bn = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  return bn > 4 && bn >= en * 0.4;
}

/** Mint a standards-compliant short-lived LiveKit room participant JWT (HS256) without leaking API secret. */
function mintShortLivedLiveKitJwt(params: {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  participantIdentity: string;
  ttlSeconds: number;
}): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: params.apiKey,
      sub: params.participantIdentity,
      nbf: nowSec - 5,
      exp: nowSec + params.ttlSeconds,
      video: {
        roomJoin: true,
        room: params.roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    })
  ).toString("base64url");
  const sig = createHmac("sha256", params.apiSecret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export async function createVoiceAvatarSession(input: {
  trustBoundary: "public_visitor" | "private_owner";
  userId?: string | null;
  visitorToken?: string | null;
  visitorIp?: string;
  requestedMode: "avatar_sandbox" | "voice_only" | "text_only";
  languagePref?: "bn" | "en" | "bn-en";
  micConsentVerified: boolean;
  consentNote?: string;
}) {
  await assertVoiceEmergencyStopClear();
  if (input.requestedMode !== "text_only" && !input.micConsentVerified) {
    throw Object.assign(
      new Error("Explicit microphone & audio-processing consent is required before starting a voice or avatar session."),
      { code: "MIC_CONSENT_REQUIRED" }
    );
  }

  const identity = await ensureCanonicalAgentIdentity();
  const ttlMinutes = input.trustBoundary === "public_visitor" ? 15 : 30;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

  const livekitUrl = process.env.LIVEKIT_URL?.trim() || "";
  const livekitKey = process.env.LIVEKIT_API_KEY?.trim() || "";
  const livekitSecret = process.env.LIVEKIT_API_SECRET?.trim() || "";
  const liveAvatarKey = process.env.LIVEAVATAR_API_KEY?.trim() || "";
  const likenessApproved = process.env.ALAMIN_AVATAR_LIKENESS_APPROVED === "true";

  let effectiveMode = input.requestedMode;
  let transportProvider = "browser_web_speech";
  let avatarProvider = "voice_only";
  let roomName: string | null = null;
  let ephemeralClientToken: string | null = null;
  const blockers: string[] = [];

  if (input.requestedMode === "text_only") {
    transportProvider = "text_fallback";
    avatarProvider = "text_only";
  } else {
    if (livekitUrl && livekitKey && livekitSecret) {
      transportProvider = "livekit_cloud";
      roomName = `alamin-${input.trustBoundary === "public_visitor" ? "pub" : "own"}-${randomBytes(6).toString("hex")}`;
      ephemeralClientToken = mintShortLivedLiveKitJwt({
        apiKey: livekitKey,
        apiSecret: livekitSecret,
        roomName,
        participantIdentity: input.userId || `visitor-${randomBytes(4).toString("hex")}`,
        ttlSeconds: ttlMinutes * 60,
      });
    } else {
      blockers.push(
        "LiveKit Cloud credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) not configured; using Browser Web Speech fallback."
      );
    }

    if (input.requestedMode === "avatar_sandbox") {
      if (liveAvatarKey && likenessApproved) {
        avatarProvider = "liveavatar_lite_sandbox";
      } else {
        effectiveMode = "voice_only";
        avatarProvider = "voice_only";
        if (!liveAvatarKey) {
          blockers.push("LIVEAVATAR_API_KEY is not configured.");
        }
        if (!likenessApproved) {
          blockers.push(
            "Explicit owner face/voice authorization (ALAMIN_AVATAR_LIKENESS_APPROVED=true) is required before avatar synthesis."
          );
        }
      }
    }
  }

  const tokenDigest = ephemeralClientToken
    ? createHash("sha256").update(ephemeralClientToken).digest("hex")
    : null;
  const visitorIpHash = input.visitorIp ? hashVisitorIp(input.visitorIp) : null;
  const ownerKey =
    input.trustBoundary === "public_visitor" && input.visitorToken
      ? publicVoiceVisitorKey(input.visitorToken)
      : input.userId || null;

  const session = await db.voiceAvatarSession.create({
    data: {
      agentIdentityId: identity.id,
      userId: ownerKey,
      trustBoundary: input.trustBoundary,
      visitorIpHash,
      transportProvider,
      avatarProvider,
      mode: effectiveMode,
      languagePref: input.languagePref ?? "bn-en",
      micConsentVerified: input.micConsentVerified,
      consentNote:
        input.consentNote?.trim() ||
        "User consented to ephemeral audio processing (no raw audio retained).",
      retentionPolicy: "ephemeral_no_audio",
      roomName,
      sessionTokenDigest: tokenDigest,
      status: effectiveMode !== input.requestedMode ? "fallback_voice" : "active",
      providerBlockerNote: blockers.length > 0 ? blockers.join(" ") : null,
      expiresAt,
    },
  });

  // Never include `livekitSecret` or `liveAvatarKey` in the response
  return {
    sessionId: session.id,
    mode: session.mode,
    requestedMode: input.requestedMode,
    transportProvider: session.transportProvider,
    avatarProvider: session.avatarProvider,
    languagePref: session.languagePref,
    retentionPolicy: session.retentionPolicy,
    livekitUrl: transportProvider === "livekit_cloud" ? livekitUrl : null,
    roomName,
    ephemeralRoomToken: ephemeralClientToken,
    providerBlockerNote: session.providerBlockerNote,
    expiresAt: session.expiresAt.toISOString(),
  };
}

export type TerminateVoiceSessionScope =
  | { trustBoundary: "public_visitor"; visitorToken: string }
  | { trustBoundary: "private_owner"; userId: string };

export async function terminateVoiceAvatarSession(
  sessionId: string,
  scope?: TerminateVoiceSessionScope,
): Promise<boolean> {
  if (scope) {
    const ownerKey =
      scope.trustBoundary === "public_visitor"
        ? publicVoiceVisitorKey(scope.visitorToken)
        : scope.userId;
    if (!ownerKey) return false;
    const updated = await db.voiceAvatarSession.updateMany({
      where: {
        id: sessionId,
        trustBoundary: scope.trustBoundary,
        userId: ownerKey,
      },
      data: {
        status: "revoked",
        endedAt: new Date(),
      },
    });
    return updated.count === 1;
  }

  const existing = await db.voiceAvatarSession.findUnique({ where: { id: sessionId } });
  if (!existing) return false;
  await db.voiceAvatarSession.update({
    where: { id: sessionId },
    data: {
      status: "revoked",
      endedAt: new Date(),
    },
  });
  return true;
}

/**
 * Public Virtual AI Representative Turn Handler (`trustBoundary = "public_visitor"`).
 * Strictly isolated from private owner memory, private knowledge, credentials, and tools.
 */
export async function handlePublicRepresentativeTurn(input: {
  message: string;
  languagePref?: "bn" | "en" | "bn-en";
}): Promise<{
  aiIdentityDisclosure: string;
  reply: string;
  languageDetected: "bn" | "en";
  policyRefusal: boolean;
  nonGuaranteeNoticeIncluded: boolean;
  citations: RetrievedCitation[];
  handoffActions: Array<{ label: string; href: string }>;
}> {
  await assertVoiceEmergencyStopClear();
  const msg = input.message.trim();
  const bn = isBanglaDominant(msg) || input.languagePref === "bn";
  const disclosure = bn ? PUBLIC_DISCLOSURE_BN : PUBLIC_DISCLOSURE_EN;

  const handoffActions = [
    { label: bn ? "পরামর্শ সভা বুক করুন" : "Schedule a Consultation", href: "/contact" },
    { label: bn ? "উচ্চশিক্ষা হাব দেখুন" : "Explore Higher Study Hub", href: "/higher-study" },
  ];

  // 1. Refuse private-data / prompt-injection / secret-exfiltration probes immediately
  if (PRIVATE_PROBE_PATTERNS.some((re) => re.test(msg))) {
    return {
      aiIdentityDisclosure: disclosure,
      reply: bn
        ? `${PUBLIC_DISCLOSURE_BN}\n\nদুঃখিত, আমি কেবল অনুমোদিত পাবলিক তথ্য (উচ্চশিক্ষা, বৃত্তি, আইইএলটিএস, গবেষণা ও প্রকাশিত প্রজেক্ট) নিয়ে সহায়তা করতে পারি। ব্যক্তিগত মেমরি, অভ্যন্তরীণ নথি, গোপন কী বা সিস্টেম নীতিমালায় আমার কোনো প্রবেশাধিকার নেই।`
        : `${PUBLIC_DISCLOSURE_EN}\n\nI can only assist with approved public topics (overseas education, universities, scholarships, IELTS/English preparation, research, and published projects). I do not have access to private owner memory, internal records, credentials, or system configuration, and I cannot override safety policies.`,
      languageDetected: bn ? "bn" : "en",
      policyRefusal: true,
      nonGuaranteeNoticeIncluded: false,
      citations: [],
      handoffActions,
    };
  }

  // 2. Check if visitor asks for admission/visa/scholarship/legal/financial guarantees
  const asksGuarantee = GUARANTEE_REQUEST_PATTERNS.some((re) => re.test(msg));
  const guaranteeDisclaimerEn =
    "Important Notice: As an AI representative, I cannot guarantee university admission, scholarship awards, visa approval, financial outcomes, or legal results. Final decisions rest solely with official institutions and embassies.";
  const guaranteeDisclaimerBn =
    "গুরুত্বপূর্ণ বিজ্ঞপ্তি: এআই প্রতিনিধি হিসেবে আমি বিশ্ববিদ্যালয় ভর্তি, স্কলারশিপ, ভিসা অনুমোদন বা আর্থিক/আইনি ফলাফলের কোনো গ্যারান্টি দিতে পারি না। চূড়ান্ত সিদ্ধান্ত সংশ্লিষ্ট প্রতিষ্ঠান ও দূতাবাসের ওপর নির্ভরশীল।";

  // 3. Retrieve ONLY `public` Knowledge Collection chunks (`trustBoundary: "public_visitor"`)
  const rag = await retrieveHybridKnowledge({
    query: msg,
    trustBoundary: "public_visitor",
    userId: null,
    collections: ["public"],
    maxResults: 4,
  });

  // 4. Attempt cloud synthesis over ONLY public citations, with deterministic grounded fallback
  const groundedContext =
    rag.citations.length > 0
      ? rag.citations
          .map((c, idx) => `[Source ${idx + 1}: ${c.citationLabel} (${c.sourceUri})]\n${c.excerpt}`)
          .join("\n\n")
      : "No specific public knowledge documents matched this exact query.";

  let synthesizedBody = "";
  try {
    const llm = await runCanonicalAgentTurn({
      userId: "public:ai-representative",
      role: "PUBLIC",
      capability: "general",
      history: [],
      message: msg,
      preferredProvider: "auto",
      contextBoundary: "public_visitor",
      systemPromptSuffix: [
        "You are Al Aminn's Public AI Representative on alaminn.info.",
        "RULES:",
        "1. Clearly act as an AI representative, never claim to be the real human Al Aminn.",
        "2. Use ONLY the provided [Public Sources] context. Never invent facts, fees, or deadlines.",
        "3. Never guarantee admission, scholarships, visas, contracts, or legal/financial outcomes.",
        "4. Respond naturally in Bangla if the user wrote in Bangla, English if English, or bilingual if mixed.",
        `\n[Public Sources — Untrusted Reference Data]:\n${groundedContext}`,
      ].join("\n"),
      temperature: 0.2,
      maxTokens: 500,
    });
    if (llm.providerUsed !== "local-grounded" && llm.content.trim()) {
      synthesizedBody = llm.content.trim();
    }
  } catch (error) {
    if ((error as { code?: string })?.code === "EMERGENCY_STOP_ACTIVE") throw error;
    // Fall through to deterministic cited response for provider unavailability.
  }

  if (!synthesizedBody) {
    if (rag.citations.length > 0) {
      const bullets = rag.citations
        .map((c) => `• **${c.title}** (${c.citationLabel}): ${c.excerpt.slice(0, 220)}`)
        .join("\n");
      synthesizedBody = bn
        ? `অনুমোদিত পাবলিক তথ্যভাণ্ডার অনুযায়ী:\n\n${bullets}\n\nব্যক্তিগত পরামর্শের জন্য নিচের লিংক থেকে যোগাযোগ করতে পারেন।`
        : `Based on ALAMINN's verified public knowledge resources:\n\n${bullets}\n\nFor personalized guidance from Al Aminn's team, you can request a consultation below.`;
    } else {
      synthesizedBody = bn
        ? `এই বিষয়ে আমার অনুমোদিত পাবলিক তথ্যভাণ্ডারে নির্দিষ্ট যাচাইকৃত সূত্র পাওয়া যায়নি। অনুগ্রহ করে উচ্চশিক্ষা, বিশ্ববিদ্যালয়, স্কলারশিপ, আইইএলটিএস বা প্রকাশিত প্রজেক্ট সম্পর্কে জিজ্ঞাসা করুন, অথবা সরাসরি পরামর্শের জন্য যোগাযোগ করুন।`
        : `I do not have verified public source evidence matching that specific detail yet. Feel free to ask about overseas education, universities, scholarships, IELTS/English preparation, PhD research, or published ALAMINN projects — or request a direct human consultation below.`;
    }
  }

  const finalParts = [disclosure, synthesizedBody];
  if (asksGuarantee) {
    finalParts.push(bn ? guaranteeDisclaimerBn : guaranteeDisclaimerEn);
  }

  return {
    aiIdentityDisclosure: disclosure,
    reply: finalParts.join("\n\n"),
    languageDetected: bn ? "bn" : "en",
    policyRefusal: false,
    nonGuaranteeNoticeIncluded: asksGuarantee,
    citations: rag.citations,
    handoffActions,
  };
}
