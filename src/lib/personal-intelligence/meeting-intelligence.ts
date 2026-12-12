/**
 * Meeting Intelligence Engine (P3)
 * ================================
 * One-tap meeting workflow with mandatory recording consent, Bangla (`bn`) and
 * English (`en`) transcription segmentation, non-invented speaker labels
 * (`Speaker 1`, `Speaker 2`, ...), structured decision/commitment/risk/question
 * extraction with exact `MeetingSegment` source references, encrypted summary
 * storage, and retention/deletion controls.
 */

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { transcribeFreeSpeech } from "@/lib/ai/free-router";
import { decryptPersonalField, encryptPersonalField } from "./crypto-envelope";

export const BENGALI_UNICODE_RE = /[\u0980-\u09FF]/;
export const LATIN_ALPHA_RE = /[A-Za-z]/;

export interface ExtractedDecision {
  id: string;
  decision: string;
  rationale: string;
  segmentIds: string[];
}

export interface ExtractedRisk {
  id: string;
  risk: string;
  segmentIds: string[];
}

export interface ExtractedQuestion {
  id: string;
  question: string;
  segmentIds: string[];
}

export interface ProposedCommitmentDraft {
  title: string;
  description: string;
  dueAt: string | null;
  requiresConfirmation: boolean;
  ambiguityNote: string | null;
  sourceSegmentIds: string[];
  sourceExcerpt: string;
}

export interface MeetingSessionView {
  id: string;
  userId: string;
  title: string;
  captureSource: string;
  languageHint: string;
  consentVerified: boolean;
  consentNote: string;
  consentRecordedAt: string | null;
  status: string;
  startedAt: string | null;
  stoppedAt: string | null;
  durationSec: number;
  audioRetained: boolean;
  retentionPolicy: string;
  expiresAt: string | null;
  accessScope: string;
  summary: string | null;
  extractedTopics: string[];
  extractedDecisions: ExtractedDecision[];
  extractedRisks: ExtractedRisk[];
  extractedQuestions: ExtractedQuestion[];
  linkedProjectId: string | null;
  linkedContactId: string | null;
  linkedOrgId: string | null;
  providerSharingLog: Array<{
    at: string;
    provider: string;
    purpose: string;
    piiRedacted: boolean;
  }>;
  segments?: Array<{
    id: string;
    sequence: number;
    speakerLabel: string;
    language: string;
    startMs: number;
    endMs: number;
    text: string;
    confidence: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

/** Detects whether a transcript line is Bangla (`bn`), English (`en`), or code-switched (`mixed`). */
export function detectSegmentLanguage(text: string): "bn" | "en" | "mixed" {
  const hasBn = BENGALI_UNICODE_RE.test(text);
  const hasEn = LATIN_ALPHA_RE.test(text);
  if (hasBn && hasEn) return "mixed";
  if (hasBn) return "bn";
  return "en";
}

function sanitizeSpeakerLabel(rawLabel?: string, fallbackIndex = 1): string {
  if (!rawLabel || !rawLabel.trim()) return `Speaker ${fallbackIndex}`;
  const clean = rawLabel.trim().slice(0, 60);
  // Only accept neutral labels like "Speaker 1" or "বক্তা ১" or explicit role tags; never invent names
  if (/^(speaker\s*\d+|বক্তা\s*[\d০-৯]+|host|participant\s*\d+|client|operator)$/i.test(clean)) {
    return clean;
  }
  return `Speaker ${fallbackIndex}`;
}

function retentionExpiry(policy: string): Date | null {
  const now = Date.now();
  if (policy === "30d") return new Date(now + 30 * 86_400_000);
  if (policy === "transcript_only_90d" || policy === "90d") return new Date(now + 90 * 86_400_000);
  if (policy === "365d") return new Date(now + 365 * 86_400_000);
  return null;
}

function safeJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function toMeetingView(
  row: {
    id: string;
    userId: string;
    title: string;
    captureSource: string;
    languageHint: string;
    consentVerified: boolean;
    consentNote: string;
    consentRecordedAt: Date | null;
    status: string;
    startedAt: Date | null;
    stoppedAt: Date | null;
    durationSec: number;
    audioRetained: boolean;
    retentionPolicy: string;
    expiresAt: Date | null;
    accessScope: string;
    summaryEncrypted: string | null;
    extractedTopics: string;
    extractedDecisions: string;
    extractedRisks: string;
    extractedQuestions: string;
    linkedProjectId: string | null;
    linkedContactId: string | null;
    linkedOrgId: string | null;
    providerSharingLog: string;
    createdAt: Date;
    updatedAt: Date;
    segments?: Array<{
      id: string;
      sequence: number;
      speakerLabel: string;
      language: string;
      startMs: number;
      endMs: number;
      text: string;
      confidence: number;
    }>;
  }
): MeetingSessionView {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    captureSource: row.captureSource,
    languageHint: row.languageHint,
    consentVerified: row.consentVerified,
    consentNote: row.consentNote,
    consentRecordedAt: row.consentRecordedAt ? row.consentRecordedAt.toISOString() : null,
    status: row.status,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    stoppedAt: row.stoppedAt ? row.stoppedAt.toISOString() : null,
    durationSec: row.durationSec,
    audioRetained: row.audioRetained,
    retentionPolicy: row.retentionPolicy,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    accessScope: row.accessScope,
    summary: row.summaryEncrypted ? decryptPersonalField(row.summaryEncrypted) : null,
    extractedTopics: safeJsonArray<string>(row.extractedTopics),
    extractedDecisions: safeJsonArray<ExtractedDecision>(row.extractedDecisions),
    extractedRisks: safeJsonArray<ExtractedRisk>(row.extractedRisks),
    extractedQuestions: safeJsonArray<ExtractedQuestion>(row.extractedQuestions),
    linkedProjectId: row.linkedProjectId,
    linkedContactId: row.linkedContactId,
    linkedOrgId: row.linkedOrgId,
    providerSharingLog: safeJsonArray(row.providerSharingLog),
    ...(row.segments ? { segments: row.segments } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Step 1 & 2: Start a meeting session ONLY when explicit recording consent is verified.
 * Fails closed (`CONSENT_REQUIRED`) if `consentVerified !== true`.
 */
export async function startMeetingCapture(input: {
  userId: string;
  title: string;
  consentVerified: boolean;
  consentNote: string;
  captureSource?: "web_browser" | "mobile_companion" | "laptop_companion" | "uploaded_audio";
  languageHint?: "bn" | "en" | "bn-en";
  retentionPolicy?: "transcript_only_90d" | "30d" | "365d" | "indefinite";
  accessScope?: "owner_only" | "approved_mcp";
  linkedProjectId?: string | null;
  linkedContactId?: string | null;
  linkedOrgId?: string | null;
}): Promise<MeetingSessionView> {
  if (!input.consentVerified) {
    throw Object.assign(
      new Error("Explicit participant recording consent is required before starting a meeting capture."),
      { code: "CONSENT_REQUIRED" }
    );
  }
  const cleanConsentNote = input.consentNote.trim();
  if (cleanConsentNote.length < 4) {
    throw Object.assign(
      new Error("Provide a brief consent confirmation note (e.g., 'All participants verbally consented')."),
      { code: "CONSENT_NOTE_REQUIRED" }
    );
  }

  const identity = await ensureCanonicalAgentIdentity();
  const now = new Date();
  const policy = input.retentionPolicy ?? "transcript_only_90d";

  const created = await db.meetingSession.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      title: input.title.trim().slice(0, 240) || "Untitled Meeting",
      captureSource: input.captureSource ?? "web_browser",
      languageHint: input.languageHint ?? "bn-en",
      consentVerified: true,
      consentNote: cleanConsentNote.slice(0, 500),
      consentRecordedAt: now,
      status: "recording",
      startedAt: now,
      audioRetained: false, // Default privacy rule: discard raw audio after transcription
      retentionPolicy: policy,
      expiresAt: retentionExpiry(policy),
      accessScope: input.accessScope ?? "owner_only",
      linkedProjectId: input.linkedProjectId || null,
      linkedContactId: input.linkedContactId || null,
      linkedOrgId: input.linkedOrgId || null,
    },
  });

  return toMeetingView(created);
}

/**
 * Step 3: Immediate one-tap stop control.
 */
export async function stopMeetingCapture(input: {
  userId: string;
  meetingId: string;
}): Promise<MeetingSessionView | null> {
  const existing = await db.meetingSession.findFirst({
    where: { id: input.meetingId, userId: input.userId, status: { not: "deleted" } },
  });
  if (!existing) return null;

  const now = new Date();
  const durationSec = existing.startedAt
    ? Math.max(1, Math.round((now.getTime() - existing.startedAt.getTime()) / 1000))
    : existing.durationSec;

  const updated = await db.meetingSession.update({
    where: { id: existing.id },
    data: {
      status: existing.status === "analyzed" ? "analyzed" : "stopped",
      stoppedAt: existing.stoppedAt ?? now,
      durationSec,
    },
    include: { segments: { orderBy: { sequence: "asc" } } },
  });

  return toMeetingView(updated);
}

/**
 * Parses raw transcript text or speaker-prefixed lines (Bangla & English) into
 * structured speaker-diarized `MeetingSegment`s without inventing real human names.
 */
export function splitTranscriptIntoSegments(rawTranscript: string): Array<{
  speakerLabel: string;
  language: "bn" | "en" | "mixed";
  startMs: number;
  endMs: number;
  text: string;
}> {
  const lines = rawTranscript
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const out: Array<{
    speakerLabel: string;
    language: "bn" | "en" | "mixed";
    startMs: number;
    endMs: number;
    text: string;
  }> = [];

  let cursorMs = 0;
  let speakerToggle = 1;

  for (const line of lines) {
    // Match neutral speaker tags like `Speaker 1: ...` or `বক্তা ২: ...`
    const speakerMatch = /^(Speaker\s*\d+|বক্তা\s*[\d০-৯]+|Participant\s*\d+|Host|Operator|Client)\s*:\s*(.+)$/i.exec(
      line
    );
    const label = speakerMatch
      ? sanitizeSpeakerLabel(speakerMatch[1], speakerToggle)
      : `Speaker ${speakerToggle}`;
    const body = (speakerMatch ? speakerMatch[2] : line).trim();
    if (!body) continue;

    const estDurationMs = Math.max(2000, Math.min(30_000, body.length * 65));
    out.push({
      speakerLabel: label,
      language: detectSegmentLanguage(body),
      startMs: cursorMs,
      endMs: cursorMs + estDurationMs,
      text: body,
    });
    cursorMs += estDurationMs;
    if (!speakerMatch) {
      speakerToggle = speakerToggle === 1 ? 2 : 1;
    }
  }

  return out;
}

/**
 * Provider-independent deterministic + bilingual (Bangla + English) extraction of
 * decisions, commitments, deadlines, risks, and unresolved questions, preserving
 * exact `MeetingSegment.id` provenance for every single extracted item!
 */
export function extractStructuredMeetingInsights(
  segments: Array<{ id: string; speakerLabel: string; language: string; text: string }>
): {
  summary: string;
  topics: string[];
  decisions: ExtractedDecision[];
  risks: ExtractedRisk[];
  questions: ExtractedQuestion[];
  proposedCommitments: ProposedCommitmentDraft[];
} {
  const decisions: ExtractedDecision[] = [];
  const risks: ExtractedRisk[] = [];
  const questions: ExtractedQuestion[] = [];
  const proposedCommitments: ProposedCommitmentDraft[] = [];
  const topicWords = new Map<string, number>();

  // Bilingual Bangla + English pattern cues
  const decisionRe =
    /\b(decided|agreed|approved|finalized|confirmed that|decision)\b|(সিদ্ধান্ত|চূড়ান্ত|অনুমোদিত|একমত)/i;
  const commitmentRe =
    /\b(will|must|action item|todo|follow up|send|prepare|submit|complete|deliver|schedule)\b|(করব|পাঠাব|জমা দেব|সম্পন্ন করব|দায়িত্ব|প্রস্তুত করব|ফলোআপ)/i;
  const riskRe =
    /\b(risk|blocker|blocked|delay|concern|issue|vulnerability|constraint)\b|(ঝুঁকি|সমস্যা|বাধা|বিলম্ব|সতর্কতা)/i;
  const deadlineRe =
    /\b(by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next week|eod|\d{4}-\d{2}-\d{2})|\d{4}-\d{2}-\d{2})\b|(আগামীকাল|আগামী সপ্তাহে|শুক্রবারের মধ্যে|সোমবারের মধ্যে|তারিখের মধ্যে)/i;

  for (const seg of segments) {
    const t = seg.text.trim();
    if (!t) continue;

    // Collect salient topic keywords (4+ chars, English & Bangla)
    for (const token of t.split(/[\s,.;:!?()[\]"']+/).filter((w) => w.length >= 4)) {
      const norm = token.toLowerCase();
      if (!/^(this|that|with|from|have|will|they|were|been|what|when|where|speaker)$/.test(norm)) {
        topicWords.set(norm, (topicWords.get(norm) ?? 0) + 1);
      }
    }

    if (t.includes("?") || /\b(whether|clarify|unsure|tbd)\b|(কিনা|প্রশ্ন|অমীমাংসিত)/i.test(t)) {
      questions.push({
        id: `q_${randomUUID().slice(0, 8)}`,
        question: t,
        segmentIds: [seg.id],
      });
    }

    if (decisionRe.test(t)) {
      decisions.push({
        id: `dec_${randomUUID().slice(0, 8)}`,
        decision: t,
        rationale: `Recorded by ${seg.speakerLabel}`,
        segmentIds: [seg.id],
      });
    }

    if (riskRe.test(t)) {
      risks.push({
        id: `risk_${randomUUID().slice(0, 8)}`,
        risk: t,
        segmentIds: [seg.id],
      });
    }

    if (commitmentRe.test(t)) {
      const deadlineHit = deadlineRe.exec(t);
      const isoDateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
      let dueAt: string | null = null;
      if (isoDateMatch) {
        const dt = new Date(`${isoDateMatch[1]}T12:00:00.000Z`);
        if (!Number.isNaN(dt.getTime())) dueAt = dt.toISOString();
      }

      const missingDeadline = !deadlineHit;
      const ambiguousOwner = /\b(someone|we should|maybe|team|কেউ একজন|হয়তো)\b/i.test(t);
      const requiresConfirmation = missingDeadline || ambiguousOwner || !dueAt;
      const ambiguityReasons: string[] = [];
      if (ambiguousOwner) ambiguityReasons.push("Responsible owner is ambiguous");
      if (!dueAt) ambiguityReasons.push("Exact due date/deadline requires confirmation");

      proposedCommitments.push({
        title: t.length > 120 ? `${t.slice(0, 117)}...` : t,
        description: `Extracted from meeting segment (${seg.speakerLabel}): "${t}"`,
        dueAt,
        requiresConfirmation,
        ambiguityNote: ambiguityReasons.length > 0 ? ambiguityReasons.join("; ") : null,
        sourceSegmentIds: [seg.id],
        sourceExcerpt: t,
      });
    }
  }

  const topics = [...topicWords.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word);

  const bnCount = segments.filter((s) => s.language === "bn" || s.language === "mixed").length;
  const enCount = segments.filter((s) => s.language === "en" || s.language === "mixed").length;
  const langSummary =
    bnCount > 0 && enCount > 0 ? "Bangla & English" : bnCount > 0 ? "Bangla" : "English";

  const summaryLines = [
    `Meeting processed (${segments.length} speaker segments, ${langSummary}).`,
    decisions.length > 0
      ? `Key Decisions (${decisions.length}): ${decisions.map((d) => d.decision).join(" | ")}`
      : "No formal final decisions detected.",
    proposedCommitments.length > 0
      ? `Action Commitments (${proposedCommitments.length}): ${proposedCommitments.filter((c) => c.requiresConfirmation).length} awaiting deadline/owner confirmation.`
      : "No explicit action commitments detected.",
    risks.length > 0 ? `Flagged Risks (${risks.length}): ${risks.map((r) => r.risk).join(" | ")}` : "",
  ].filter(Boolean);

  return {
    summary: summaryLines.join("\n"),
    topics,
    decisions,
    risks,
    questions,
    proposedCommitments,
  };
}

/**
 * Ingests either an audio Blob (transcribed via approved STT when permitted) OR
 * direct Bangla/English transcript segments, stores searchable `MeetingSegment` rows,
 * extracts provenance-linked decisions & commitments, creates `AccountabilityCommitment`
 * drafts (flagging ambiguous deadlines/owners for human confirmation), and discards raw audio.
 */
export async function ingestAndAnalyzeMeeting(input: {
  userId: string;
  meetingId: string;
  transcriptText?: string;
  segmentsInput?: Array<{
    speakerLabel?: string;
    language?: "bn" | "en" | "mixed";
    startMs?: number;
    endMs?: number;
    text: string;
  }>;
  audioBlob?: Blob;
  audioFilename?: string;
  allowExternalStt?: boolean;
}): Promise<{
  meeting: MeetingSessionView;
  createdCommitmentIds: string[];
  transcriptionProvider: string | null;
}> {
  const session = await db.meetingSession.findFirst({
    where: { id: input.meetingId, userId: input.userId, status: { not: "deleted" } },
  });
  if (!session) {
    throw Object.assign(new Error("Meeting session not found."), { code: "NOT_FOUND" });
  }
  if (!session.consentVerified) {
    throw Object.assign(
      new Error("Cannot transcribe or analyze a meeting without verified recording consent."),
      { code: "CONSENT_REQUIRED" }
    );
  }

  let rawText = input.transcriptText?.trim() ?? "";
  let transcriptionProvider: string | null = null;
  const sharingLog = safeJsonArray<{
    at: string;
    provider: string;
    purpose: string;
    piiRedacted: boolean;
  }>(session.providerSharingLog);

  if (input.audioBlob && input.audioBlob.size > 0) {
    if (!input.allowExternalStt) {
      throw Object.assign(
        new Error("External audio transcription requires explicit provider data-sharing authorization."),
        { code: "EXTERNAL_STT_NOT_AUTHORIZED" }
      );
    }
    const sttResult = await transcribeFreeSpeech(
      input.audioBlob,
      input.audioFilename || "meeting-capture.webm"
    );
    rawText = sttResult.text.trim();
    transcriptionProvider = sttResult.providerUsed;
    sharingLog.push({
      at: new Date().toISOString(),
      provider: sttResult.providerUsed,
      purpose: "speech_to_text_transcription",
      piiRedacted: false,
    });
  }

  const parsedSegments =
    input.segmentsInput && input.segmentsInput.length > 0
      ? input.segmentsInput.map((s, idx) => ({
          speakerLabel: sanitizeSpeakerLabel(s.speakerLabel, (idx % 2) + 1),
          language: s.language ?? detectSegmentLanguage(s.text),
          startMs: s.startMs ?? idx * 4000,
          endMs: s.endMs ?? (idx + 1) * 4000,
          text: s.text.trim(),
        }))
      : splitTranscriptIntoSegments(rawText);

  if (parsedSegments.length === 0) {
    throw Object.assign(new Error("No non-empty transcript segments supplied."), {
      code: "EMPTY_TRANSCRIPT",
    });
  }

  const identity = await ensureCanonicalAgentIdentity();
  const now = new Date();

  const result = await db.$transaction(async (tx) => {
    const existingCount = await tx.meetingSegment.count({ where: { meetingId: session.id } });
    const createdSegments: Array<{
      id: string;
      sequence: number;
      speakerLabel: string;
      language: string;
      startMs: number;
      endMs: number;
      text: string;
      confidence: number;
    }> = [];

    for (let i = 0; i < parsedSegments.length; i++) {
      const seg = parsedSegments[i];
      const savedSeg = await tx.meetingSegment.create({
        data: {
          meetingId: session.id,
          sequence: existingCount + i + 1,
          speakerLabel: seg.speakerLabel,
          language: seg.language,
          startMs: seg.startMs,
          endMs: seg.endMs,
          text: seg.text,
          confidence: 0.92,
        },
      });
      createdSegments.push(savedSeg);
    }

    const allSegments = await tx.meetingSegment.findMany({
      where: { meetingId: session.id },
      orderBy: { sequence: "asc" },
    });

    const insights = extractStructuredMeetingInsights(allSegments);
    const createdCommitmentIds: string[] = [];

    for (const draft of insights.proposedCommitments) {
      const commitment = await tx.accountabilityCommitment.create({
        data: {
          userId: input.userId,
          agentIdentityId: identity.id,
          title: draft.title,
          description: draft.description,
          stage: draft.requiresConfirmation ? "understood" : "confirmed",
          ambiguityNote: draft.ambiguityNote,
          requiresConfirmation: draft.requiresConfirmation,
          priority: "medium",
          dueAt: draft.dueAt ? new Date(draft.dueAt) : null,
          linkedProjectId: session.linkedProjectId,
          linkedContactId: session.linkedContactId,
          meetingId: session.id,
          sourceType: "meeting_segment",
          sourceSegmentIds: JSON.stringify(draft.sourceSegmentIds),
          sourceExcerpt: draft.sourceExcerpt,
        },
      });
      createdCommitmentIds.push(commitment.id);
    }

    // Store an episodic memory reference (marked as model_summary, NOT verified fact)
    await tx.personalMemoryItem.create({
      data: {
        userId: input.userId,
        agentIdentityId: identity.id,
        memoryType: "meeting_episode",
        epistemicKind: "model_summary",
        title: `Meeting Summary: ${session.title}`,
        contentEncrypted: encryptPersonalField(insights.summary),
        sourceType: "meeting_transcript",
        sourceRef: `meeting:${session.id}`,
        confidence: 0.8,
        verifiedByUser: false,
        accessScope: session.accessScope,
        relatedProjectId: session.linkedProjectId,
        relatedContactId: session.linkedContactId,
        relatedMeetingId: session.id,
        retentionPolicy: "90d",
        expiresAt: retentionExpiry("90d"),
        status: "active",
        correctionHistory: JSON.stringify([
          {
            at: now.toISOString(),
            actorId: input.userId,
            action: "auto_captured_episode",
            note: "Stored as model_summary (unverified until owner confirms)",
          },
        ]),
      },
    });

    const updatedMeeting = await tx.meetingSession.update({
      where: { id: session.id },
      data: {
        status: "analyzed",
        stoppedAt: session.stoppedAt ?? now,
        audioRetained: false, // Raw audio buffer is never persisted to disk/DB
        summaryEncrypted: encryptPersonalField(insights.summary),
        extractedTopics: JSON.stringify(insights.topics),
        extractedDecisions: JSON.stringify(insights.decisions),
        extractedRisks: JSON.stringify(insights.risks),
        extractedQuestions: JSON.stringify(insights.questions),
        providerSharingLog: JSON.stringify(sharingLog),
      },
      include: { segments: { orderBy: { sequence: "asc" } } },
    });

    return { updatedMeeting, createdCommitmentIds };
  });

  return {
    meeting: toMeetingView(result.updatedMeeting),
    createdCommitmentIds: result.createdCommitmentIds,
    transcriptionProvider,
  };
}

export async function listMeetings(input: {
  userId: string;
  query?: string;
  mcpOnly?: boolean;
  limit?: number;
}): Promise<MeetingSessionView[]> {
  const q = input.query?.trim();
  const rows = await db.meetingSession.findMany({
    where: {
      userId: input.userId,
      status: { not: "deleted" },
      ...(input.mcpOnly ? { accessScope: "approved_mcp" } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { segments: { some: { text: { contains: q } } } },
            ],
          }
        : {}),
    },
    include: { segments: { orderBy: { sequence: "asc" } } },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, input.limit ?? 30)),
  });

  return rows.map(toMeetingView);
}

export async function getMeetingById(input: {
  userId: string;
  meetingId: string;
  mcpOnly?: boolean;
}): Promise<MeetingSessionView | null> {
  const row = await db.meetingSession.findFirst({
    where: {
      id: input.meetingId,
      userId: input.userId,
      status: { not: "deleted" },
      ...(input.mcpOnly ? { accessScope: "approved_mcp" } : {}),
    },
    include: { segments: { orderBy: { sequence: "asc" } } },
  });
  return row ? toMeetingView(row) : null;
}

export async function deleteMeetingSession(input: {
  userId: string;
  meetingId: string;
  hardDelete?: boolean;
}): Promise<boolean> {
  const existing = await db.meetingSession.findFirst({
    where: { id: input.meetingId, userId: input.userId },
  });
  if (!existing) return false;

  if (input.hardDelete) {
    await db.meetingSession.delete({ where: { id: existing.id } });
    return true;
  }

  await db.$transaction([
    db.meetingSegment.deleteMany({ where: { meetingId: existing.id } }),
    db.meetingSession.update({
      where: { id: existing.id },
      data: {
        status: "deleted",
        summaryEncrypted: null,
        extractedTopics: "[]",
        extractedDecisions: "[]",
        extractedRisks: "[]",
        extractedQuestions: "[]",
        consentNote: "[DELETED_BY_OWNER]",
      },
    }),
  ]);
  return true;
}
