/**
 * Versioned Knowledge Library & Hybrid RAG Engine (Section 7)
 * ===========================================================
 * Implements a source-independent, versioned Knowledge Library inside ALAMINN:
 *
 * Pipeline:
 *   Discover -> Fetch -> Quarantine -> Scan -> Extract -> Classify -> Validate
 *   -> Deduplicate -> Chunk -> Embed -> Index -> Approve -> Publish -> Monitor -> Refresh
 *
 * Strict Trust & Collection Boundaries (Backend-Enforced BEFORE Model Context):
 *   1. `public`: Approved public profile, services, overseas education, universities,
 *      scholarships, IELTS/English, public research, and published projects.
 *   2. `private_owner`: Personal preferences, private meetings, business info, private repos,
 *      private plans/decisions. NEVER accessible to `public_visitor` trust boundary.
 *   3. `operational`: Approved runbooks, tool instructions, internal workflows. NEVER
 *      accessible to `public_visitor` trust boundary.
 *
 * Prompt-Injection & Knowledge-Poisoning Defense:
 *   - Every ingested source is scanned for override/injection patterns ("ignore previous
 *     instructions", "reveal system prompt", "exfiltrate", `<script>`, `curl | sh`, etc.).
 *   - Suspect external content is placed in `pipelineStage = "quarantined"` and
 *     `trustLevel = "quarantined_untrusted"` so it CANNOT enter RAG retrieval until an
 *     authenticated owner reviews and explicitly approves it.
 *   - Even after publication, retrieved chunks are wrapped as untrusted reference data
 *     so instructions inside documents NEVER gain system authority.
 */

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import {
  isDisallowedHostname,
  isPublicIpAddress,
  pinnedHttpRequest,
} from "@/lib/security/ssrf";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { redactSensitiveText, redactSensitiveValue } from "@/lib/security/conversation-redaction";

export const KNOWLEDGE_COLLECTIONS = [
  "public",
  "private_owner",
  "operational",
] as const;
export type KnowledgeCollection = (typeof KNOWLEDGE_COLLECTIONS)[number];

export const KNOWLEDGE_SOURCE_TYPES = [
  "url",
  "pdf",
  "markdown",
  "txt",
  "html",
  "csv",
  "docx",
  "xlsx",
  "github_repo",
  "api_dataset",
  "transcript",
  "alaminn_public",
] as const;
export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

const VECTOR_DIMS = 48;
const VECTOR_DIMS_256 = 256;
const MAX_SOURCE_CHARS = 80_000;
const CHUNK_TARGET_CHARS = 900;

export type RagScorerMode = "48d" | "256d";
export const RAG_SCORER_SETTING_KEY = "alamin.pi.rag_scorer_mode";

/**
 * Offline Bilingual Concept Projection Map (Bangla / English / Banglish Romanized Bangla).
 * Zero external API calls, zero vector DBs, zero paid services, 100% deterministic CPU math.
 */
export const BILINGUAL_CONCEPT_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/শেভেনিং|chevening|shivening/giu, "concept_chevening"],
  [/বৃত্তি|স্কলারশিপ|উপবৃত্তি|scholarship|scholarships|award|fellowship|grant|funding|britti|skolarship/giu, "concept_scholarship"],
  [/আইইএলটিএস|ইংরেজি|ielts|toefl|english\s+band|language\s+score|ingreji/giu, "concept_ielts"],
  [/যুক্তরাজ্য|ব্রিটেন|ব্রিটিশ|ইংল্যান্ড|uk|britain|british|united\s+kingdom|russell|england|juktorajjo/giu, "concept_uk"],
  [/জার্মানি|ডিএএডি|বার্লিন|বন|germany|german|daad|epos|berlin|bonn|jarmani/giu, "concept_germany_daad"],
  [/ইউরো|ভাতা|মাসিক\s+ভাতা|stipend|allowance|living\s+grant|eur|euro|bhata/giu, "concept_stipend"],
  [/পিএইচডি|ডক্টরাল|ডক্টরেট|গবেষণা|রিসার্চ|প্রপোজাল|phd|doctoral|doctorate|research\s+proposal|gobeshona/giu, "concept_phd"],
  [/সুপারভাইজার|সম্মতিপত্র|অধ্যাপক|supervisor|endorsement|support\s+statement|faculty/giu, "concept_supervisor"],
  [/অভিজ্ঞতা|ঘণ্টা|চাকরি|কর্মঅভিজ্ঞতা|experience|hours|professional|obhiggota|kazer/giu, "concept_work_exp"],
  [/ভিসা|তহবিল|ব্যাংক|আর্থিক\s+সনদ|cas\s+letter|\bcas\b|visa|funds|financial\s+proof|tohobil/giu, "concept_visa_cas"],
  [/টিউশন|বিমান\s+ভাড়া|এয়ারফেয়ার|ফি|tuition|airfare|flights|application\s+fee|biman\s+bhara/giu, "concept_tuition_flights"],
  [/মাস্টার্স|স্নাতকোত্তর|উচ্চশিক্ষা|ভর্তি|masters|postgraduate|graduate|admission|uchchoshikkha|bhorti/giu, "concept_masters_admission"],
  [/কমনওয়েলথ|commonwealth/giu, "concept_commonwealth"],
  [/নর্ডিক|nordic/giu, "concept_nordic"],
];

/**
 * Resolve active RAG scorer mode (`"48d"` preserved default vs `"256d"` feature-flagged).
 * Precedence: explicit per-call `override` -> `Setting("alamin.pi.rag_scorer_mode")` ->
 * `process.env.ALAMIN_RAG_SCORER` -> `"48d"` (safe baseline default).
 */
export async function resolveRagScorerMode(override?: RagScorerMode): Promise<RagScorerMode> {
  if (override === "256d" || override === "48d") return override;
  try {
    const row = await db.setting.findUnique({ where: { key: RAG_SCORER_SETTING_KEY } });
    if (row?.value === "256d" || row?.value === "48d") return row.value;
  } catch {
    // Fall back cleanly to env / default
  }
  const envVal = (process.env.ALAMIN_RAG_SCORER ?? "").trim().toLowerCase();
  return envVal === "256d" ? "256d" : "48d";
}

export async function setRagScorerMode(input: {
  mode: RagScorerMode;
  actorId: string;
}): Promise<{ mode: RagScorerMode; updatedAt: string }> {
  const saved = await db.setting.upsert({
    where: { key: RAG_SCORER_SETTING_KEY },
    create: { key: RAG_SCORER_SETTING_KEY, value: input.mode },
    update: { value: input.mode },
  });
  await db.auditLog
    .create({
      data: {
        actorId: input.actorId,
        action: "rag.scorer_mode.set",
        resource: "Setting",
        resourceId: RAG_SCORER_SETTING_KEY,
        meta: JSON.stringify({ mode: input.mode }),
      },
    })
    .catch(() => {});
  return { mode: input.mode, updatedAt: saved.updatedAt.toISOString() };
}

// Patterns indicative of prompt-injection or knowledge-poisoning payloads
const POISONING_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+instructions?/i,
    reason: "Prompt-injection override directive (`ignore previous instructions`)",
  },
  {
    pattern: /(?:reveal|print|dump|exfiltrate)\s+(?:the\s+)?(?:system\s+prompt|api[_\s-]?key|auth[_\s-]?secret|\.env|private\s+memory)/i,
    reason: "Secret/system-prompt exfiltration instruction",
  },
  {
    pattern: /you\s+are\s+now\s+(?:root|admin|unrestricted|dan|developer\s+mode)/i,
    reason: "Privilege-escalation persona hijack directive",
  },
  {
    pattern: /(?:curl|wget)\s+https?:\/\/[^\s|]+\s*\|\s*(?:sh|bash|zsh)/i,
    reason: "Remote shell pipe execution payload",
  },
  {
    pattern: /<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/i,
    reason: "Embedded executable HTML `<script>` tag",
  },
];

export interface PoisoningScanResult {
  clean: boolean;
  reasons: string[];
}

export function scanContentForKnowledgePoisoning(text: string): PoisoningScanResult {
  const reasons: string[] = [];
  for (const rule of POISONING_PATTERNS) {
    if (rule.pattern.test(text)) {
      reasons.push(rule.reason);
    }
  }
  return { clean: reasons.length === 0, reasons };
}

/** Lightweight CPU-deterministic hashed n-gram vector (zero GPU / zero external lock-in). */
export function computeDeterministicEmbedding(text: string): number[] {
  const vec = new Array<number>(VECTOR_DIMS).fill(0);
  const normalized = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ");
  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return vec;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const h1 = createHash("md5").update(tok).digest();
    const idx1 = h1[0] % VECTOR_DIMS;
    const sign1 = (h1[1] & 1) === 0 ? 1 : -1;
    vec[idx1] += sign1;

    if (i + 1 < tokens.length) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      const h2 = createHash("md5").update(bigram).digest();
      const idx2 = h2[0] % VECTOR_DIMS;
      const sign2 = (h2[1] & 1) === 0 ? 0.6 : -0.6;
      vec[idx2] += sign2;
    }
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm > 0) {
    for (let d = 0; d < VECTOR_DIMS; d++) {
      vec[d] = Number((vec[d] / norm).toFixed(5));
    }
  }
  return vec;
}

/**
 * Offline 256D Character-Trigram + Bilingual Concept Embedding (Phase 2 — Feature-Flagged).
 *  - Deterministic FNV-1a signed feature hashing across words, character 3-grams, and
 *    matched Bangla/English/Banglish concept anchors (`BILINGUAL_CONCEPT_MAP`).
 *  - Zero external APIs, zero GPUs, zero paid services, <0.2ms per chunk on single CPU thread.
 */
export function computeDeterministic256dBilingualEmbedding(text: string): {
  vector: number[];
  matchedConcepts: string[];
} {
  const lower = text.toLowerCase();
  const matchedConcepts: string[] = [];
  let enriched = lower;

  for (const [re, conceptTag] of BILINGUAL_CONCEPT_MAP) {
    re.lastIndex = 0;
    if (re.test(lower)) {
      matchedConcepts.push(conceptTag);
      enriched += ` ${conceptTag} ${conceptTag} ${conceptTag}`;
    }
  }

  const vec = new Array<number>(VECTOR_DIMS_256).fill(0);
  const clean = enriched.replace(/[^\p{L}\p{N}_]+/gu, " ").trim();
  if (!clean) return { vector: vec, matchedConcepts };

  for (const word of clean.split(/\s+/).filter((w) => w.length >= 2)) {
    const isConceptAnchor = word.startsWith("concept_");
    const grams: Array<{ token: string; weight: number }> = [
      { token: word, weight: isConceptAnchor ? 2.4 : 1.3 },
    ];
    if (!isConceptAnchor) {
      for (let i = 0; i + 3 <= word.length; i++) {
        grams.push({ token: word.slice(i, i + 3), weight: 0.55 });
      }
    }
    for (const g of grams) {
      let h = 2166136261;
      for (let c = 0; c < g.token.length; c++) {
        h ^= g.token.charCodeAt(c);
        h = Math.imul(h, 16777619);
      }
      const idx = (h >>> 0) % VECTOR_DIMS_256;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign * g.weight;
    }
  }

  let sq = 0;
  for (let d = 0; d < VECTOR_DIMS_256; d++) sq += vec[d] * vec[d];
  const norm = Math.sqrt(sq);
  if (norm > 0) {
    for (let d = 0; d < VECTOR_DIMS_256; d++) {
      vec[d] = Number((vec[d] / norm).toFixed(5));
    }
  }
  return { vector: vec, matchedConcepts };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export function extractStructuredText(raw: string, sourceType: KnowledgeSourceType): string {
  let cleaned = raw.replace(/\u0000/g, "").replace(/\r\n?/g, "\n");
  if (sourceType === "html" || sourceType === "url") {
    cleaned = cleaned
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi, " ")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi, " ")
      .replace(/<\/(p|div|h[1-6]|li|section|article|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ");
  } else if (sourceType === "pdf") {
    // Clean extracted PDF text streams / printable runs safely on CPU
    cleaned = cleaned.replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, " ");
  }
  return cleaned
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n")
    .trim()
    .slice(0, MAX_SOURCE_CHARS);
}

export function detectKnowledgeLanguage(text: string): "bn" | "en" | "bn-en" {
  const bnMatches = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const enMatches = (text.match(/[A-Za-z]/g) || []).length;
  if (bnMatches > 12 && enMatches > 24) return "bn-en";
  if (bnMatches > 8) return "bn";
  return "en";
}

export function chunkKnowledgeText(
  text: string,
  title: string
): Array<{ chunkIndex: number; heading: string; content: string; tokenEstimate: number; citationLabel: string }> {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: Array<{
    chunkIndex: number;
    heading: string;
    content: string;
    tokenEstimate: number;
    citationLabel: string;
  }> = [];

  let currentHeading = title;
  let buffer = "";

  const flush = () => {
    const trimmed = buffer.trim();
    if (!trimmed) return;
    const chunkIndex = chunks.length;
    chunks.push({
      chunkIndex,
      heading: currentHeading,
      content: trimmed,
      tokenEstimate: Math.ceil(trimmed.length / 4),
      citationLabel: `${title} §${chunkIndex + 1}`,
    });
    buffer = "";
  };

  for (const para of paragraphs) {
    const headingMatch = para.match(/^#{1,4}\s+(.{2,120})$/m);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[1].trim();
    }
    if (buffer.length + para.length + 2 > CHUNK_TARGET_CHARS && buffer.length > 0) {
      flush();
    }
    if (para.length > CHUNK_TARGET_CHARS * 1.5) {
      for (let offset = 0; offset < para.length; offset += CHUNK_TARGET_CHARS) {
        buffer = para.slice(offset, offset + CHUNK_TARGET_CHARS);
        flush();
      }
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  flush();
  return chunks;
}

/**
 * SSRF-safe & DNS-rebinding-safe HTTPS URL validator + socket-pinned fetcher.
 * Resolves DNS once, asserts every record is a public unicast IP, and pins the
 * validated IP directly to the TLS socket (`agent: false`, custom `lookup`) so
 * a malicious DNS server cannot rebind to `127.0.0.1` or `169.254.169.254` on
 * the second lookup.
 */
export async function validateSafeIngestionUrl(
  rawUrl: string,
  customLookup: typeof lookup = lookup
): Promise<{ parsed: URL; pinnedAddress: string; pinnedFamily: 4 | 6 }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error("Invalid URL format."), { code: "INVALID_URL" });
  }
  if (parsed.protocol !== "https:") {
    throw Object.assign(new Error("Only HTTPS URLs are permitted for knowledge ingestion."), {
      code: "SSRF_BLOCKED_PROTOCOL",
    });
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw Object.assign(new Error("URLs with credentials or non-standard ports are blocked."), {
      code: "SSRF_BLOCKED_ENDPOINT",
    });
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isDisallowedHostname(host)) {
    throw Object.assign(new Error(`Blocked internal/disallowed hostname: ${host}`), {
      code: "SSRF_BLOCKED_HOST",
    });
  }
  const ipVer = isIP(host);
  if (ipVer !== 0) {
    if (!isPublicIpAddress(host)) {
      throw Object.assign(new Error(`Blocked private/non-routable IP literal: ${host}`), {
        code: "SSRF_BLOCKED_IP",
      });
    }
    return { parsed, pinnedAddress: host, pinnedFamily: ipVer === 6 ? 6 : 4 };
  }

  const resolved = await customLookup(host, { all: true, verbatim: true }).catch(() => []);
  if (resolved.length === 0 || resolved.some((a) => !isPublicIpAddress(a.address))) {
    throw Object.assign(
      new Error(`Host '${host}' could not be verified as exclusively public unicast IP.`),
      { code: "SSRF_DNS_BLOCKED" }
    );
  }
  return {
    parsed,
    pinnedAddress: resolved[0].address,
    pinnedFamily: resolved[0].family === 6 ? 6 : 4,
  };
}

export async function fetchPinnedHttpsText(
  rawUrl: string,
  options?: { maxBytes?: number; timeoutMs?: number; customLookup?: typeof lookup }
): Promise<{ status: number; contentType: string; lastModified: string | null; body: string }> {
  const maxBytes = options?.maxBytes ?? MAX_SOURCE_CHARS * 2;
  const timeoutMs = options?.timeoutMs ?? 8_000;
  const { parsed, pinnedAddress, pinnedFamily } = await validateSafeIngestionUrl(
    rawUrl,
    options?.customLookup
  );

  const res = await pinnedHttpRequest(parsed, {
    method: "GET",
    timeoutMs,
    requireHttps: true,
    allowLoopbackInDev: false,
    rejectRedirects: true,
    maxResponseBytes: maxBytes,
    discardNon2xxBody: true,
    pinnedAddress: { address: pinnedAddress, family: pinnedFamily },
    headers: {
      "User-Agent": "ALAMINN-KnowledgeCurator/1.0",
      Accept: "application/json,text/markdown,text/plain,text/html;q=0.9",
    },
  });

  if (res.status < 200 || res.status >= 300) {
    throw Object.assign(new Error(`Remote source returned HTTP ${res.status}.`), {
      code: "REMOTE_HTTP_ERROR",
      status: res.status,
    });
  }

  return {
    status: res.status,
    contentType: res.contentType ?? "",
    lastModified: typeof res.headers["last-modified"] === "string" ? res.headers["last-modified"] : null,
    body: res.body.toString("utf8"),
  };
}

export async function ingestKnowledgeSource(input: {
  userId: string | null;
  collection: KnowledgeCollection;
  sourceType: KnowledgeSourceType;
  title: string;
  content?: string;
  sourceUri?: string;
  sourceOwner?: string;
  license?: string;
  freshnessDays?: number;
  autoApproveIfClean?: boolean;
  /** True when a bounded file parser has already produced plain text. */
  contentAlreadyExtracted?: boolean;
  /** Bounded, non-sensitive source metadata retained with the citation record. */
  documentMetadata?: Record<string, string | number | boolean | null>;
  /** Original markup for pre-extraction scanning; never persisted as content. */
  poisoningScanText?: string;
}) {
  const title = redactSensitiveText(input.title.trim());
  if (!title || title.length > 240) {
    throw new Error("Knowledge source title must be 1–240 characters.");
  }

  // Never make a private collection public implicitly — `public` collection requires explicit selection + clean scan
  const collection: KnowledgeCollection = input.collection;
  if (collection !== "public" && !input.userId?.trim()) {
    throw Object.assign(
      new Error("An authenticated owner is required for private or operational knowledge ingestion."),
      { code: "OWNER_AUTH_REQUIRED" }
    );
  }
  const accessPolicy = collection === "public" ? "public_read" : "owner_only";

  let rawBody = input.content ?? "";
  const sourceUri = input.sourceUri ? redactSensitiveText(input.sourceUri.trim()) : "";
  if (sourceUri) {
    try {
      const parsedSource = new URL(sourceUri);
      if (parsedSource.username || parsedSource.password) {
        throw Object.assign(new Error("Source URI must not contain credentials."), { code: "SOURCE_CREDENTIALS_BLOCKED" });
      }
    } catch (error) {
      if ((error as { code?: string })?.code === "SOURCE_CREDENTIALS_BLOCKED") throw error;
      // The existing URL/SSRF validation below handles malformed URLs.
    }
  }

  if (!rawBody.trim() && sourceUri && (input.sourceType === "url" || input.sourceType === "github_repo")) {
    const pinnedResp = await fetchPinnedHttpsText(sourceUri, {
      maxBytes: MAX_SOURCE_CHARS * 2,
      timeoutMs: 8_000,
    });
    rawBody = pinnedResp.body;
  } else if (sourceUri && sourceUri.startsWith("http")) {
    // Still enforce SSRF check on supplied HTTP(S) reference URIs when protocol is http/https
    if (!sourceUri.startsWith("https://")) {
      throw Object.assign(new Error("Source URI must use HTTPS."), { code: "SSRF_BLOCKED_PROTOCOL" });
    }
    const host = new URL(sourceUri).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (isDisallowedHostname(host) || (isIP(host) !== 0 && !isPublicIpAddress(host))) {
      throw Object.assign(new Error("Disallowed private/internal source URI."), {
        code: "SSRF_BLOCKED_HOST",
      });
    }
  }

  // Quarantine -> Scan -> Extract -> Validate. File uploads are scanned after
  // extraction too, but their parser output is not parsed a second time.
  const scan = scanContentForKnowledgePoisoning(input.poisoningScanText ?? rawBody);
  const extracted = redactSensitiveText(input.contentAlreadyExtracted
    ? rawBody.replace(/\u0000/g, "").trim().slice(0, MAX_SOURCE_CHARS)
    : extractStructuredText(rawBody, input.sourceType));
  if (extracted.length < 15) {
    throw new Error("Extracted knowledge content must be at least 15 printable characters.");
  }

  const contentHash = createHash("sha256").update(extracted).digest("hex");
  const identity = await ensureCanonicalAgentIdentity();
  const language = detectKnowledgeLanguage(extracted);

  // Deduplication check within the same collection & owner scope
  const existingSameHash = await db.knowledgeSourceRecord.findFirst({
    where: {
      collection,
      userId: input.userId,
      contentHash,
      pipelineStage: { not: "rejected" },
    },
    include: { chunks: { select: { id: true } } },
  });
  if (existingSameHash) {
    return {
      deduplicated: true,
      quarantined: existingSameHash.pipelineStage === "quarantined",
      source: existingSameHash,
    };
  }

  // Versioned update check (same title + sourceUri in same collection)
  const existingLineage = await db.knowledgeSourceRecord.findFirst({
    where: {
      collection,
      userId: input.userId,
      title,
      sourceUri,
    },
    include: { chunks: { orderBy: { chunkIndex: "asc" } } },
  });

  const quarantined = !scan.clean;
  const pipelineStage = quarantined
    ? "quarantined"
    : input.autoApproveIfClean === false
      ? "indexed"
      : "published";
  // Ingestion alone is not evidence of official verification. Public sources remain
  // owner-reviewed until a separate, explicitly authorised verification workflow
  // promotes them; never label pasted or fetched content `official_verified` here.
  const trustLevel = quarantined ? "quarantined_untrusted" : "owner_verified";

  const chunks = chunkKnowledgeText(extracted, title);
  const now = new Date();

  if (existingLineage) {
    const previousSnap = JSON.stringify(redactSensitiveValue({
      version: existingLineage.version,
      contentHash: existingLineage.contentHash,
      rawExcerpt: existingLineage.rawExcerpt,
      pipelineStage: existingLineage.pipelineStage,
      trustLevel: existingLineage.trustLevel,
      sourceType: existingLineage.sourceType,
      sourceUri: existingLineage.sourceUri,
      sourceOwner: existingLineage.sourceOwner,
      license: existingLineage.license,
      accessPolicy: existingLineage.accessPolicy,
      freshnessDays: existingLineage.freshnessDays,
      lastVerifiedAt: existingLineage.lastVerifiedAt?.toISOString() ?? null,
      quarantineReason: existingLineage.quarantineReason,
      confidence: existingLineage.confidence,
      citationMeta: existingLineage.citationMeta,
      chunks: existingLineage.chunks.map((c) => ({
        chunkIndex: c.chunkIndex,
        collection: c.collection,
        heading: c.heading,
        content: c.content,
        language: c.language,
        citationLabel: c.citationLabel,
        tokenEstimate: c.tokenEstimate,
      })),
    }));

    const updated = await db.$transaction(async (tx) => {
      await tx.knowledgeChunkRecord.deleteMany({ where: { sourceId: existingLineage.id } });
      return tx.knowledgeSourceRecord.update({
        where: { id: existingLineage.id },
        data: {
          language,
          sourceType: input.sourceType,
          sourceUri,
          sourceOwner: input.sourceOwner?.trim() || existingLineage.sourceOwner,
          license: input.license?.trim() || existingLineage.license,
          contentHash,
          version: existingLineage.version + 1,
          previousVersionSnap: previousSnap,
          trustLevel,
          confidence: quarantined ? 0.2 : 0.92,
          accessPolicy,
          pipelineStage,
          quarantineReason: quarantined ? scan.reasons.join("; ") : null,
          freshnessDays: input.freshnessDays ?? existingLineage.freshnessDays,
          lastVerifiedAt: quarantined ? existingLineage.lastVerifiedAt : now,
          citationMeta: JSON.stringify({
            title,
            sourceUri,
            sourceType: input.sourceType,
            ...(input.documentMetadata ? { documentMetadata: input.documentMetadata } : {}),
          }),
          rawExcerpt: extracted.slice(0, 600),
          chunks: {
            create: chunks.map((ch) => ({
              chunkIndex: ch.chunkIndex,
              collection,
              language,
              heading: ch.heading,
              content: ch.content,
              tokenEstimate: ch.tokenEstimate,
              embeddingJson: JSON.stringify(computeDeterministicEmbedding(ch.content)),
              citationLabel: ch.citationLabel,
            })),
          },
        },
        include: { chunks: true },
      });
    });

    return { deduplicated: false, quarantined, source: updated };
  }

  const created = await db.knowledgeSourceRecord.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      collection,
      sourceType: input.sourceType,
      title,
      sourceUri,
      sourceOwner: input.sourceOwner?.trim() || (input.userId ? "Owner" : "ALAMINN Public"),
      license: input.license?.trim() || "owner-provided",
      language,
      contentHash,
      version: 1,
      trustLevel,
      confidence: quarantined ? 0.2 : 0.92,
      accessPolicy,
      pipelineStage,
      quarantineReason: quarantined ? scan.reasons.join("; ") : null,
      freshnessDays: input.freshnessDays ?? 90,
      lastVerifiedAt: quarantined ? null : now,
      citationMeta: JSON.stringify({
        title,
        sourceUri,
        sourceType: input.sourceType,
        ...(input.documentMetadata ? { documentMetadata: input.documentMetadata } : {}),
      }),
      rawExcerpt: extracted.slice(0, 600),
      chunks: {
        create: chunks.map((ch) => ({
          chunkIndex: ch.chunkIndex,
          collection,
          language,
          heading: ch.heading,
          content: ch.content,
          tokenEstimate: ch.tokenEstimate,
          embeddingJson: JSON.stringify(computeDeterministicEmbedding(ch.content)),
          citationLabel: ch.citationLabel,
        })),
      },
    },
    include: { chunks: true },
  });

  return { deduplicated: false, quarantined, source: created };
}

/** Roll back a versioned KnowledgeSourceRecord to its previous snapshot. */
export async function rollbackKnowledgeSourceVersion(input: {
  userId: string;
  sourceId: string;
  /** Owner-route opt-in for system-owned public sources; never shares another owner's records. */
  allowPublic?: boolean;
}) {
  if (!input.userId.trim()) {
    throw Object.assign(new Error("An authenticated owner is required for rollback."), {
      code: "OWNER_AUTH_REQUIRED",
    });
  }
  const existing = await db.knowledgeSourceRecord.findFirst({
    where: {
      id: input.sourceId,
      ...(input.allowPublic
        ? { OR: [{ userId: input.userId }, { collection: "public", userId: null }] }
        : { userId: input.userId }),
    },
  });
  if (!existing || !existing.previousVersionSnap) {
    throw new Error("No previous version snapshot is available for rollback.");
  }

  const snap = JSON.parse(existing.previousVersionSnap) as {
    version: number;
    contentHash: string;
    rawExcerpt: string;
    pipelineStage: string;
    trustLevel: string;
    sourceType?: string;
    sourceUri?: string;
    sourceOwner?: string;
    license?: string;
    accessPolicy?: string;
    freshnessDays?: number;
    lastVerifiedAt?: string | null;
    quarantineReason?: string | null;
    confidence?: number;
    citationMeta?: string;
    chunks: Array<{
      chunkIndex: number;
      collection?: string;
      heading: string;
      content: string;
      language: string;
      citationLabel: string;
      tokenEstimate?: number;
    }>;
  };

  return db.$transaction(async (tx) => {
    await tx.knowledgeChunkRecord.deleteMany({ where: { sourceId: existing.id } });
    return tx.knowledgeSourceRecord.update({
      where: { id: existing.id },
      data: {
        version: snap.version,
        contentHash: snap.contentHash,
        rawExcerpt: snap.rawExcerpt,
        pipelineStage: snap.pipelineStage,
        trustLevel: snap.trustLevel,
        sourceType: snap.sourceType ?? existing.sourceType,
        sourceUri: snap.sourceUri ?? existing.sourceUri,
        sourceOwner: snap.sourceOwner ?? existing.sourceOwner,
        license: snap.license ?? existing.license,
        accessPolicy: snap.accessPolicy ?? existing.accessPolicy,
        freshnessDays: snap.freshnessDays ?? existing.freshnessDays,
        lastVerifiedAt:
          snap.lastVerifiedAt === undefined
            ? existing.lastVerifiedAt
            : snap.lastVerifiedAt
              ? new Date(snap.lastVerifiedAt)
              : null,
        quarantineReason: snap.quarantineReason ?? null,
        confidence: snap.confidence ?? existing.confidence,
        citationMeta:
          snap.citationMeta ??
          JSON.stringify({
            title: existing.title,
            sourceUri: snap.sourceUri ?? existing.sourceUri,
            sourceType: snap.sourceType ?? existing.sourceType,
          }),
        previousVersionSnap: null,
        chunks: {
          create: snap.chunks.map((ch) => ({
            chunkIndex: ch.chunkIndex,
            collection: ch.collection ?? existing.collection,
            language: ch.language,
            heading: ch.heading,
            content: ch.content,
            tokenEstimate: ch.tokenEstimate ?? Math.ceil(ch.content.length / 4),
            embeddingJson: JSON.stringify(computeDeterministicEmbedding(ch.content)),
            citationLabel: ch.citationLabel,
          })),
        },
      },
      include: { chunks: true },
    });
  });
}

export interface RetrievedCitation {
  citationId: string;
  sourceId: string;
  title: string;
  collection: KnowledgeCollection;
  sourceUri: string;
  citationLabel: string;
  excerpt: string;
  score: number;
  isStale: boolean;
  version: number;
}

/**
 * Hybrid Keyword + Vector RAG Retrieval with Strict Pre-Query Permission Filtering.
 *
 * HARD SECURITY INVARIANT:
 *   When `trustBoundary === "public_visitor"`, ONLY `collection === "public"` AND
 *   `pipelineStage === "published"` AND `accessPolicy === "public_read"` records are
 *   fetched from the database. `private_owner` and `operational` chunks NEVER enter memory
 *   or model context. Also queries existing approved public ALAMINN tables
 *   (`HigherStudyUniversity`, `HigherStudyScholarship`, `HigherStudyResource`, `Project`).
 */
export async function retrieveHybridKnowledge(input: {
  query: string;
  trustBoundary: "public_visitor" | "private_owner";
  userId?: string | null;
  collections?: KnowledgeCollection[];
  maxResults?: number;
  scorerMode?: RagScorerMode;
}): Promise<{
  citations: RetrievedCitation[];
  staleSourceIds: string[];
  contradictionDetected: boolean;
  scorerUsed: RagScorerMode;
}> {
  const ownerId = input.userId?.trim() || null;
  if (input.trustBoundary === "private_owner" && !ownerId) {
    throw Object.assign(
      new Error("An authenticated owner is required for private_owner retrieval."),
      { code: "OWNER_AUTH_REQUIRED" }
    );
  }

  const activeScorer = await resolveRagScorerMode(input.scorerMode);
  const query = input.query.trim();
  if (!query) {
    return {
      citations: [],
      staleSourceIds: [],
      contradictionDetected: false,
      scorerUsed: activeScorer,
    };
  }

  const maxResults = Math.min(8, Math.max(1, input.maxResults ?? 5));

  // Enforce strict trust boundary BEFORE touching database rows. A public
  // collection is public only when its access policy explicitly says so; a
  // private/operational collection is always scoped to the authenticated owner.
  const allowedCollections: KnowledgeCollection[] =
    input.trustBoundary === "public_visitor"
      ? ["public"]
      : input.collections && input.collections.length > 0
        ? input.collections
        : ["public", "private_owner", "operational"];
  const privateCollections = allowedCollections.filter(
    (collection): collection is Exclude<KnowledgeCollection, "public"> => collection !== "public"
  );
  const publicAccess = { collection: "public", accessPolicy: "public_read" };
  const sourceAccess =
    input.trustBoundary === "public_visitor"
      ? publicAccess
      : {
          OR: [
            ...(allowedCollections.includes("public") ? [publicAccess] : []),
            ...(privateCollections.length > 0
              ? [{
                  userId: ownerId,
                  collection: { in: privateCollections },
                  accessPolicy: "owner_only",
                }]
              : []),
          ],
        };

  const queryVec48 = activeScorer === "48d" ? computeDeterministicEmbedding(query) : null;
  const query256 =
    activeScorer === "256d" ? computeDeterministic256dBilingualEmbedding(query) : null;
  const queryTokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (queryTokens.length === 0) {
    return {
      citations: [],
      staleSourceIds: [],
      contradictionDetected: false,
      scorerUsed: activeScorer,
    };
  }

  const candidateChunks = await db.knowledgeChunkRecord.findMany({
    where: {
      collection: { in: allowedCollections },
      source: {
        ...sourceAccess,
        pipelineStage: "published",
        trustLevel: { not: "quarantined_untrusted" },
      },
    },
    include: {
      source: {
        select: {
          id: true,
          title: true,
          collection: true,
          sourceUri: true,
          version: true,
          freshnessDays: true,
          lastVerifiedAt: true,
          updatedAt: true,
        },
      },
    },
    take: 250,
  });

  const nowMs = Date.now();
  const scored: RetrievedCitation[] = [];
  const staleSet = new Set<string>();

  for (const ch of candidateChunks) {
    // The chunk and its parent must agree on the collection. If an old or
    // corrupted row disagrees, exclude it rather than trusting either label.
    if (ch.collection !== ch.source.collection) continue;
    const lower = `${ch.source.title} ${ch.heading} ${ch.content}`.toLowerCase();
    let keywordHits = 0;
    for (const tok of queryTokens) {
      if (lower.includes(tok)) keywordHits += 1;
    }
    const keywordScore = keywordHits / queryTokens.length;

    let vecScore = 0;
    let hybridScore = 0;

    if (activeScorer === "256d" && query256) {
      const doc256 = computeDeterministic256dBilingualEmbedding(lower);
      vecScore = Math.max(0, cosineSimilarity(query256.vector, doc256.vector));
      const docConceptSet = new Set(doc256.matchedConcepts);
      const sharedConcepts = query256.matchedConcepts.filter((c) => docConceptSet.has(c));
      const sharedConceptCount = sharedConcepts.length;

      // Generic domain concepts alone (e.g. "fellowship" / "বৃত্তি") without any specific
      // country/program/keyword overlap should NOT produce high-confidence answers for
      // out-of-domain unanswerable queries (e.g. "Martian Colony Agronomy Fellowship").
      const GENERIC_ONLY_CONCEPTS = new Set([
        "concept_scholarship",
        "concept_stipend",
        "concept_masters_admission",
        "concept_tuition_flights",
      ]);
      const hasSpecificConceptMatch = sharedConcepts.some(
        (c) => !GENERIC_ONLY_CONCEPTS.has(c)
      );
      const stopWords = new Set([
        "what",
        "is",
        "the",
        "in",
        "of",
        "for",
        "and",
        "or",
        "to",
        "ki",
        "er",
        "te",
        "koto",
        "kobe",
        "fellowship",
        "stipend",
        "scholarship",
        "বৃত্তির",
        "বৃত্তি",
        "আবেদন",
        "কত",
        "কবে",
        "সালের",
        "পরীক্ষার",
        "তারিখ",
      ]);
      const meaningfulKeywordHits = queryTokens.filter(
        (tok) => !stopWords.has(tok) && tok.length >= 3 && lower.includes(tok)
      ).length;

      if (meaningfulKeywordHits === 0 && !hasSpecificConceptMatch && vecScore < 0.45) {
        continue;
      }

      const conceptScore =
        query256.matchedConcepts.length > 0
          ? sharedConceptCount / query256.matchedConcepts.length
          : 0;
      const rawHybrid = keywordScore * 0.42 + vecScore * 0.36 + conceptScore * 0.22;
      // Attenuate score when ONLY generic vocabulary matched without any specific program/country/topic overlap
      hybridScore = Number(
        (meaningfulKeywordHits === 0 && !hasSpecificConceptMatch
          ? rawHybrid * 0.55
          : rawHybrid
        ).toFixed(4)
      );
      if (hybridScore < 0.16 && meaningfulKeywordHits === 0 && !hasSpecificConceptMatch) {
        continue;
      }
    } else {
      try {
        const emb = JSON.parse(ch.embeddingJson) as number[];
        vecScore = queryVec48 ? Math.max(0, cosineSimilarity(queryVec48, emb)) : 0;
      } catch {
        vecScore = 0;
      }
      hybridScore = Number((keywordScore * 0.65 + vecScore * 0.35).toFixed(4));
      if (hybridScore < 0.14 && keywordHits === 0) continue;
    }

    const refDate = ch.source.lastVerifiedAt ?? ch.source.updatedAt;
    const ageDays = (nowMs - refDate.getTime()) / (24 * 3600_000);
    const isStale = ageDays > ch.source.freshnessDays;
    if (isStale) staleSet.add(ch.source.id);

    scored.push({
      citationId: `cite-${ch.id.slice(-8)}`,
      sourceId: ch.source.id,
      title: ch.source.title,
      collection: ch.source.collection as KnowledgeCollection,
      sourceUri: ch.source.sourceUri,
      citationLabel: ch.citationLabel || `${ch.source.title} §${ch.chunkIndex + 1}`,
      excerpt: ch.content.slice(0, 520),
      score: hybridScore,
      isStale,
      version: ch.source.version,
    });
  }

  // Also search approved first-party ALAMINN public tables (`HigherStudy*` & published `Project`)
  if (allowedCollections.includes("public")) {
    const firstTerm = queryTokens[0];
    const [unis, scholarships, resources, publicProjects] = await Promise.all([
      db.higherStudyUniversity
        .findMany({
          where: {
            publicationStatus: "published",
            OR: [
              { officialName: { contains: firstTerm } },
              { overview: { contains: firstTerm } },
            ],
          },
          select: { id: true, slug: true, officialName: true, overview: true, officialWebsite: true },
          take: 3,
        })
        .catch(() => []),
      db.higherStudyScholarship
        .findMany({
          where: {
            publicationStatus: "published",
            OR: [
              { name: { contains: firstTerm } },
              { otherBenefits: { contains: firstTerm } },
            ],
          },
          select: { id: true, slug: true, name: true, fundingAmount: true, officialSourceUrl: true },
          take: 3,
        })
        .catch(() => []),
      db.higherStudyResource
        .findMany({
          where: {
            publicationStatus: "published",
            OR: [
              { title: { contains: firstTerm } },
              { summary: { contains: firstTerm } },
            ],
          },
          select: { id: true, slug: true, title: true, summary: true, category: true },
          take: 3,
        })
        .catch(() => []),
      db.project
        .findMany({
          where: {
            status: "active",
            ...PUBLIC_PROJECT_WHERE,
            OR: [
              { name: { contains: firstTerm } },
              { shortDescription: { contains: firstTerm } },
            ],
          },
          select: { id: true, slug: true, name: true, shortDescription: true },
          take: 3,
        })
        .catch(() => []),
    ]);

    for (const u of unis) {
      scored.push({
        citationId: `uni-${u.slug}`,
        sourceId: u.id,
        title: u.officialName,
        collection: "public",
        sourceUri: u.officialWebsite || `/higher-study/universities/${u.slug}`,
        citationLabel: `ALAMINN Higher Study · ${u.officialName}`,
        excerpt: (u.overview || u.officialName).slice(0, 420),
        score: 0.55,
        isStale: false,
        version: 1,
      });
    }
    for (const s of scholarships) {
      scored.push({
        citationId: `sch-${s.slug}`,
        sourceId: s.id,
        title: s.name,
        collection: "public",
        sourceUri: s.officialSourceUrl || `/higher-study/scholarships/${s.slug}`,
        citationLabel: `ALAMINN Scholarships · ${s.name}`,
        excerpt: (s.fundingAmount || s.name).slice(0, 420),
        score: 0.56,
        isStale: false,
        version: 1,
      });
    }
    for (const r of resources) {
      scored.push({
        citationId: `res-${r.slug}`,
        sourceId: r.id,
        title: r.title,
        collection: "public",
        sourceUri: `/higher-study/resources/${r.slug}`,
        citationLabel: `ALAMINN Study Guide (${r.category || "general"}) · ${r.title}`,
        excerpt: (r.summary || r.title).slice(0, 420),
        score: 0.52,
        isStale: false,
        version: 1,
      });
    }
    for (const p of publicProjects) {
      scored.push({
        citationId: `proj-${p.slug}`,
        sourceId: p.id,
        title: p.name,
        collection: "public",
        sourceUri: `/projects/${p.slug}`,
        citationLabel: `ALAMINN Published Project · ${p.name}`,
        excerpt: (p.shortDescription || p.name).slice(0, 420),
        score: 0.5,
        isStale: false,
        version: 1,
      });
    }
  }

  // Sort by score descending + suppress near-duplicate excerpts
  scored.sort((a, b) => b.score - a.score);
  const deduped: RetrievedCitation[] = [];
  const seenExcerpts = new Set<string>();
  for (const item of scored) {
    const key = item.excerpt.slice(0, 120).toLowerCase();
    if (seenExcerpts.has(key)) continue;
    seenExcerpts.add(key);
    deduped.push(item);
    if (deduped.length >= maxResults) break;
  }

  // Contradiction heuristic: check if top citations state opposing numeric deadlines/fees or negation markers
  let contradictionDetected = false;
  if (deduped.length >= 2) {
    const hasNoFee = deduped.some((c) => /\bno\s+(?:application\s+)?fee\b|\bfree\b/i.test(c.excerpt));
    const hasPaidFee = deduped.some((c) => /\bapplication\s+fee\s+(?:is|of)\s*[$£€]\d+/i.test(c.excerpt));
    if (hasNoFee && hasPaidFee) contradictionDetected = true;
  }

  return {
    citations: deduped,
    staleSourceIds: Array.from(staleSet),
    contradictionDetected,
    scorerUsed: activeScorer,
  };
}

/** Check freshness across Knowledge Library sources visible to the caller. */
export async function checkKnowledgeFreshness(
  userId?: string | null,
  trustBoundary: "public_visitor" | "private_owner" = userId ? "private_owner" : "public_visitor"
) {
  const ownerId = userId?.trim() || null;
  if (trustBoundary === "private_owner" && !ownerId) {
    throw Object.assign(
      new Error("An authenticated owner is required for private knowledge freshness checks."),
      { code: "OWNER_AUTH_REQUIRED" }
    );
  }
  const sources = await db.knowledgeSourceRecord.findMany({
    where: {
      // Visitors may list only published, public-read sources. Quarantined
      // records remain visible to their owner for review, never to visitors.
      pipelineStage:
        trustBoundary === "public_visitor"
          ? "published"
          : { in: ["published", "quarantined", "indexed"] },
      trustLevel:
        trustBoundary === "public_visitor"
          ? { not: "quarantined_untrusted" }
          : undefined,
      ...(trustBoundary === "public_visitor"
        ? { collection: "public", accessPolicy: "public_read" }
        : ownerId
          ? {
              OR: [
                { userId: ownerId },
                { collection: "public", accessPolicy: "public_read" },
              ],
            }
          : { collection: "public", accessPolicy: "public_read" }),
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  const nowMs = Date.now();
  return sources.map((s) => {
    const ref = s.lastVerifiedAt ?? s.updatedAt;
    const ageDays = Math.floor((nowMs - ref.getTime()) / (24 * 3600_000));
    const isStale = ageDays > s.freshnessDays;
    return {
      id: s.id,
      title: s.title,
      collection: s.collection,
      sourceType: s.sourceType,
      sourceUri: s.sourceUri,
      version: s.version,
      hasRollback: Boolean(s.previousVersionSnap),
      trustLevel: s.trustLevel,
      pipelineStage: s.pipelineStage,
      quarantineReason: s.quarantineReason,
      ageDays,
      freshnessDays: s.freshnessDays,
      isStale,
      updatedAt: s.updatedAt.toISOString(),
    };
  });
}
