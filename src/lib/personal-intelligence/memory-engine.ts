/**
 * Personal Memory Engine (P1)
 * ===========================
 * Structured, provider-independent Personal Memory Core bound to the single
 * canonical `alaminn-agent` identity and strict per-user ownership.
 *
 * Key Guarantees:
 *  - Changing the AI inference provider/model NEVER alters or erases stored memory.
 *  - Separates 10 structured memory types (personal, episodic, semantic, procedural, prospective).
 *  - Enforces epistemic discipline (`fact` | `user_instruction` | `model_summary` | `inferred` | `unconfirmed_suggestion`).
 *  - HARD RULE: An AI-generated or inferred item (`model_summary`, `inferred`, `unconfirmed_suggestion`)
 *    CANNOT be stored as `verifiedByUser = true` or promoted to `fact` without explicit human confirmation.
 *  - Encrypts content at rest via AES-256-GCM envelopes and preserves an immutable correction/deletion history.
 */

import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { decryptPersonalField, encryptPersonalField } from "./crypto-envelope";
import { redactSensitiveText } from "@/lib/security/conversation-redaction";

export const PERSONAL_MEMORY_TYPES = [
  "personal_preference",
  "person_relationship",
  "project_organization",
  "decision_rationale",
  "meeting_episode",
  "business_knowledge",
  "procedure_workflow",
  "task_commitment",
  "pending_question",
  "future_reminder",
] as const;

export type PersonalMemoryType = (typeof PERSONAL_MEMORY_TYPES)[number];

export const EPISTEMIC_KINDS = [
  "fact",
  "user_instruction",
  "model_summary",
  "inferred",
  "unconfirmed_suggestion",
] as const;

export type EpistemicKind = (typeof EPISTEMIC_KINDS)[number];

export const MEMORY_SOURCE_TYPES = [
  "user_explicit",
  "meeting_transcript",
  "document_reference",
  "workflow_output",
  "model_inference",
  "companion_capture",
] as const;

export type MemorySourceType = (typeof MEMORY_SOURCE_TYPES)[number];

export const MEMORY_ACCESS_SCOPES = [
  "owner_only",
  "approved_mcp",
  "workspace_shared",
] as const;

export type MemoryAccessScope = (typeof MEMORY_ACCESS_SCOPES)[number];

export const MEMORY_RETENTION_POLICIES = [
  "indefinite",
  "30d",
  "90d",
  "365d",
  "until_expiry",
] as const;

export type MemoryRetentionPolicy = (typeof MEMORY_RETENTION_POLICIES)[number];

export interface PersonalMemoryView {
  id: string;
  userId: string;
  memoryType: PersonalMemoryType;
  epistemicKind: EpistemicKind;
  title: string;
  content: string;
  sourceType: MemorySourceType;
  sourceRef: string | null;
  confidence: number;
  verifiedByUser: boolean;
  lastVerifiedAt: string | null;
  accessScope: MemoryAccessScope;
  relatedProjectId: string | null;
  relatedContactId: string | null;
  relatedMeetingId: string | null;
  retentionPolicy: MemoryRetentionPolicy;
  expiresAt: string | null;
  status: string;
  correctionHistory: Array<{
    at: string;
    actorId: string;
    action: string;
    note?: string;
    previousDigest?: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

function computeRetentionExpiry(
  policy: MemoryRetentionPolicy,
  explicitExpiry?: string | Date | null
): Date | null {
  if (explicitExpiry) {
    const parsed = new Date(explicitExpiry);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const now = Date.now();
  if (policy === "30d") return new Date(now + 30 * 86_400_000);
  if (policy === "90d") return new Date(now + 90 * 86_400_000);
  if (policy === "365d") return new Date(now + 365 * 86_400_000);
  return null;
}

function parseHistory(raw: string): PersonalMemoryView["correctionHistory"] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toView(row: {
  id: string;
  userId: string;
  memoryType: string;
  epistemicKind: string;
  title: string;
  contentEncrypted: string;
  sourceType: string;
  sourceRef: string | null;
  confidence: number;
  verifiedByUser: boolean;
  lastVerifiedAt: Date | null;
  accessScope: string;
  relatedProjectId: string | null;
  relatedContactId: string | null;
  relatedMeetingId: string | null;
  retentionPolicy: string;
  expiresAt: Date | null;
  status: string;
  correctionHistory: string;
  createdAt: Date;
  updatedAt: Date;
}): PersonalMemoryView {
  return {
    id: row.id,
    userId: row.userId,
    memoryType: row.memoryType as PersonalMemoryType,
    epistemicKind: row.epistemicKind as EpistemicKind,
    title: redactSensitiveText(row.title),
    content: redactSensitiveText(decryptPersonalField(row.contentEncrypted)),
    sourceType: row.sourceType as MemorySourceType,
    sourceRef: row.sourceRef ? redactSensitiveText(row.sourceRef) : null,
    confidence: row.confidence,
    verifiedByUser: row.verifiedByUser,
    lastVerifiedAt: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
    accessScope: row.accessScope as MemoryAccessScope,
    relatedProjectId: row.relatedProjectId,
    relatedContactId: row.relatedContactId,
    relatedMeetingId: row.relatedMeetingId,
    retentionPolicy: row.retentionPolicy as MemoryRetentionPolicy,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    status: row.status,
    correctionHistory: parseHistory(row.correctionHistory),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createPersonalMemory(input: {
  userId: string;
  memoryType: PersonalMemoryType;
  epistemicKind: EpistemicKind;
  title: string;
  content: string;
  sourceType?: MemorySourceType;
  sourceRef?: string | null;
  confidence?: number;
  explicitHumanVerification?: boolean;
  accessScope?: MemoryAccessScope;
  relatedProjectId?: string | null;
  relatedContactId?: string | null;
  relatedMeetingId?: string | null;
  retentionPolicy?: MemoryRetentionPolicy;
  expiresAt?: string | Date | null;
}): Promise<PersonalMemoryView> {
  if (!input.userId.trim()) throw new Error("Authenticated owner userId is required.");
  const title = redactSensitiveText(input.title.trim());
  const content = redactSensitiveText(input.content.trim());
  if (!title || title.length > 240) throw new Error("Memory title must be 1–240 characters.");
  if (!content || content.length > 12_000) throw new Error("Memory content must be 1–12,000 characters.");

  const identity = await ensureCanonicalAgentIdentity();
  const sourceType = input.sourceType ?? "user_explicit";

  // Epistemic guardrail: model-inferred or workflow-generated items can NEVER
  // silently enter the vault as a verified personal fact without explicit human confirmation.
  const isModelDerived =
    input.epistemicKind === "model_summary" ||
    input.epistemicKind === "inferred" ||
    input.epistemicKind === "unconfirmed_suggestion" ||
    sourceType === "workflow_output" ||
    sourceType === "model_inference";

  let effectiveKind: EpistemicKind = input.epistemicKind;
  if (
    (sourceType === "workflow_output" || sourceType === "model_inference") &&
    effectiveKind === "fact" &&
    !input.explicitHumanVerification
  ) {
    effectiveKind = sourceType === "model_inference" ? "inferred" : "unconfirmed_suggestion";
  }

  const verifiedByUser = isModelDerived
    ? Boolean(input.explicitHumanVerification)
    : input.explicitHumanVerification ?? (sourceType === "user_explicit");

  const confidence = Math.max(
    0,
    Math.min(1, input.confidence ?? (verifiedByUser ? 1.0 : isModelDerived ? 0.65 : 0.85))
  );
  const retentionPolicy = input.retentionPolicy ?? "indefinite";
  const expiresAt = computeRetentionExpiry(retentionPolicy, input.expiresAt);
  const now = new Date();

  const history = [
    {
      at: now.toISOString(),
      actorId: input.userId,
      action: "created",
      note: `epistemicKind=${effectiveKind}; source=${sourceType}`,
    },
  ];

  const created = await db.personalMemoryItem.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      memoryType: input.memoryType,
      epistemicKind: effectiveKind,
      title,
      contentEncrypted: encryptPersonalField(content),
      sourceType,
      sourceRef: input.sourceRef ? redactSensitiveText(input.sourceRef.trim()) || null : null,
      confidence,
      verifiedByUser,
      lastVerifiedAt: verifiedByUser ? now : null,
      accessScope: input.accessScope ?? "owner_only",
      relatedProjectId: input.relatedProjectId || null,
      relatedContactId: input.relatedContactId || null,
      relatedMeetingId: input.relatedMeetingId || null,
      retentionPolicy,
      expiresAt,
      status: "active",
      correctionHistory: JSON.stringify(history),
    },
  });

  return toView(created);
}

export async function listPersonalMemories(input: {
  userId: string;
  memoryType?: PersonalMemoryType;
  epistemicKind?: EpistemicKind;
  onlyVerified?: boolean;
  mcpOnly?: boolean;
  query?: string;
  includeDeleted?: boolean;
  limit?: number;
}): Promise<PersonalMemoryView[]> {
  const now = new Date();
  const rows = await db.personalMemoryItem.findMany({
    where: {
      userId: input.userId,
      ...(input.includeDeleted ? {} : { status: "active" }),
      ...(input.memoryType ? { memoryType: input.memoryType } : {}),
      ...(input.epistemicKind ? { epistemicKind: input.epistemicKind } : {}),
      ...(input.onlyVerified ? { verifiedByUser: true } : {}),
      ...(input.mcpOnly ? { accessScope: { in: ["approved_mcp", "workspace_shared"] } } : {}),
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ updatedAt: "desc" }],
    take: Math.min(200, Math.max(1, input.limit ?? 50)),
  });

  const views = rows.map(toView);
  const q = input.query?.trim().toLowerCase();
  if (!q) return views;
  return views.filter(
    (v) =>
      v.title.toLowerCase().includes(q) ||
      v.content.toLowerCase().includes(q) ||
      v.memoryType.toLowerCase().includes(q)
  );
}

/**
 * Explicitly confirm, correct, or supersede a memory item with full audit provenance.
 */
export async function updatePersonalMemory(input: {
  userId: string;
  memoryId: string;
  title?: string;
  content?: string;
  epistemicKind?: EpistemicKind;
  confirmAsVerified?: boolean;
  accessScope?: MemoryAccessScope;
  retentionPolicy?: MemoryRetentionPolicy;
  correctionNote?: string;
}): Promise<PersonalMemoryView | null> {
  const existing = await db.personalMemoryItem.findFirst({
    where: { id: input.memoryId, userId: input.userId, status: { not: "deleted" } },
  });
  if (!existing) return null;

  const previousPlain = decryptPersonalField(existing.contentEncrypted);
  const previousDigest = createHash("sha256").update(previousPlain).digest("hex").slice(0, 16);
  const history = parseHistory(existing.correctionHistory);
  const now = new Date();

  const nextKind = (input.epistemicKind ?? existing.epistemicKind) as EpistemicKind;
  const nextVerified =
    input.confirmAsVerified !== undefined ? input.confirmAsVerified : existing.verifiedByUser;

  // Prevent promoting to `fact` unless the owner explicitly confirms verification
  if (nextKind === "fact" && !nextVerified) {
    throw new Error("Promoting an item to a confirmed personal fact requires explicit user verification.");
  }

  history.push({
    at: now.toISOString(),
    actorId: input.userId,
    action: input.confirmAsVerified ? "verified_and_updated" : "corrected",
    note: input.correctionNote ? redactSensitiveText(input.correctionNote.trim()) || `epistemicKind=${nextKind}` : `epistemicKind=${nextKind}`,
    previousDigest,
  });

  const nextRetention = (input.retentionPolicy ?? existing.retentionPolicy) as MemoryRetentionPolicy;

  const updated = await db.personalMemoryItem.update({
    where: { id: existing.id },
    data: {
      ...(input.title !== undefined ? { title: redactSensitiveText(input.title.trim()) } : {}),
      ...(input.content !== undefined
        ? { contentEncrypted: encryptPersonalField(redactSensitiveText(input.content.trim())) }
        : {}),
      epistemicKind: nextKind,
      verifiedByUser: nextVerified,
      ...(input.confirmAsVerified ? { lastVerifiedAt: now, confidence: 1.0 } : {}),
      ...(input.accessScope ? { accessScope: input.accessScope } : {}),
      ...(input.retentionPolicy
        ? {
            retentionPolicy: nextRetention,
            expiresAt: computeRetentionExpiry(nextRetention, existing.expiresAt),
          }
        : {}),
      correctionHistory: JSON.stringify(history),
    },
  });

  return toView(updated);
}

/**
 * Policy-compliant deletion: scrubs encrypted content and marks status='deleted'
 * (or hard-deletes when requested for full erasure) while recording deletion provenance.
 */
export async function deletePersonalMemory(input: {
  userId: string;
  memoryId: string;
  hardDelete?: boolean;
}): Promise<boolean> {
  const existing = await db.personalMemoryItem.findFirst({
    where: { id: input.memoryId, userId: input.userId },
  });
  if (!existing) return false;

  if (input.hardDelete) {
    await db.personalMemoryItem.delete({ where: { id: existing.id } });
    return true;
  }

  const history = parseHistory(existing.correctionHistory);
  history.push({
    at: new Date().toISOString(),
    actorId: input.userId,
    action: "deleted_and_scrubbed",
  });

  await db.personalMemoryItem.update({
    where: { id: existing.id },
    data: {
      contentEncrypted: encryptPersonalField("[REDACTED_BY_USER_DELETION]"),
      status: "deleted",
      correctionHistory: JSON.stringify(history),
    },
  });
  return true;
}
