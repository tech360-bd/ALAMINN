/**
 * Closed-Loop Accountability Engine (P4)
 * ======================================
 * Lifecycle:
 *   CAPTURE -> UNDERSTAND -> CONFIRM -> SCHEDULE -> MONITOR -> REMIND -> VERIFY -> CLOSE
 *   (+ snoozed, waiting_external, cancelled)
 *
 * Non-negotiable Integrity Rules:
 *  - Never silently mark an overdue or active commitment `closed`.
 *  - Closing a commitment (`verified` / `closed`) requires non-empty `completionEvidence`
 *    and an authorized actor ID.
 *  - Confirming an extracted commitment optionally creates/links an ALAMINN CRM `Task` row
 *    so there is NO duplicate, disconnected task database.
 *  - Fires in-app `Notification` records when `reminderAt <= now` and reports overdue,
 *    blocked/waiting-on-external, and unconfirmed commitments in Daily & Weekly Briefings.
 */

import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";

export const COMMITMENT_STAGES = [
  "captured",
  "understood",
  "confirmed",
  "scheduled",
  "monitoring",
  "reminded",
  "verified",
  "closed",
  "snoozed",
  "cancelled",
  "waiting_external",
] as const;

export type CommitmentStage = (typeof COMMITMENT_STAGES)[number];

export interface CommitmentView {
  id: string;
  userId: string;
  title: string;
  description: string;
  stage: CommitmentStage;
  isOverdue: boolean;
  ambiguityNote: string | null;
  requiresConfirmation: boolean;
  confirmedAt: string | null;
  priority: string;
  dueAt: string | null;
  snoozedUntil: string | null;
  reminderAt: string | null;
  lastRemindedAt: string | null;
  reminderCount: number;
  waitingOnLabel: string | null;
  delegatedToContactId: string | null;
  linkedTaskId: string | null;
  linkedProjectId: string | null;
  linkedContactId: string | null;
  meetingId: string | null;
  sourceType: string;
  sourceSegmentIds: string[];
  sourceExcerpt: string | null;
  completionEvidence: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function parseIds(raw: string): string[] {
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function toCommitmentView(
  row: {
    id: string;
    userId: string;
    title: string;
    description: string;
    stage: string;
    ambiguityNote: string | null;
    requiresConfirmation: boolean;
    confirmedAt: Date | null;
    priority: string;
    dueAt: Date | null;
    snoozedUntil: Date | null;
    reminderAt: Date | null;
    lastRemindedAt: Date | null;
    reminderCount: number;
    waitingOnLabel: string | null;
    delegatedToContactId: string | null;
    linkedTaskId: string | null;
    linkedProjectId: string | null;
    linkedContactId: string | null;
    meetingId: string | null;
    sourceType: string;
    sourceSegmentIds: string;
    sourceExcerpt: string | null;
    completionEvidence: string | null;
    completedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  },
  now = new Date()
): CommitmentView {
  const terminal = row.stage === "closed" || row.stage === "cancelled";
  const snoozedActive = Boolean(row.snoozedUntil && row.snoozedUntil.getTime() > now.getTime());
  const isOverdue = Boolean(
    !terminal && !snoozedActive && row.dueAt && row.dueAt.getTime() < now.getTime()
  );

  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    stage: row.stage as CommitmentStage,
    isOverdue,
    ambiguityNote: row.ambiguityNote,
    requiresConfirmation: row.requiresConfirmation,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    priority: row.priority,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    snoozedUntil: row.snoozedUntil ? row.snoozedUntil.toISOString() : null,
    reminderAt: row.reminderAt ? row.reminderAt.toISOString() : null,
    lastRemindedAt: row.lastRemindedAt ? row.lastRemindedAt.toISOString() : null,
    reminderCount: row.reminderCount,
    waitingOnLabel: row.waitingOnLabel,
    delegatedToContactId: row.delegatedToContactId,
    linkedTaskId: row.linkedTaskId,
    linkedProjectId: row.linkedProjectId,
    linkedContactId: row.linkedContactId,
    meetingId: row.meetingId,
    sourceType: row.sourceType,
    sourceSegmentIds: parseIds(row.sourceSegmentIds),
    sourceExcerpt: row.sourceExcerpt,
    completionEvidence: row.completionEvidence,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createCommitment(input: {
  userId: string;
  title: string;
  description?: string;
  priority?: "low" | "medium" | "high" | "critical";
  dueAt?: string | Date | null;
  reminderAt?: string | Date | null;
  requiresConfirmation?: boolean;
  ambiguityNote?: string | null;
  linkedProjectId?: string | null;
  linkedContactId?: string | null;
  meetingId?: string | null;
  sourceType?: "manual" | "meeting_segment" | "voice_note" | "mcp_client";
  sourceSegmentIds?: string[];
  sourceExcerpt?: string | null;
  syncCrmTask?: boolean;
}): Promise<CommitmentView> {
  const title = input.title.trim();
  if (!title || title.length > 300) {
    throw new Error("Commitment title must be between 1 and 300 characters.");
  }

  const identity = await ensureCanonicalAgentIdentity();
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  const reminderAt = input.reminderAt
    ? new Date(input.reminderAt)
    : dueAt
      ? new Date(dueAt.getTime() - 3600_000) // Default 1 hour before dueAt
      : null;
  if ((dueAt && Number.isNaN(dueAt.getTime())) || (reminderAt && Number.isNaN(reminderAt.getTime()))) {
    throw Object.assign(new Error("Commitment dates must be valid ISO date values."), {
      code: "INVALID_COMMITMENT_DATE",
    });
  }

  const needsConfirm = Boolean(input.requiresConfirmation);
  const initialStage: CommitmentStage = needsConfirm
    ? "understood"
    : dueAt
      ? "scheduled"
      : "confirmed";

  const created = await db.$transaction(async (tx) => {
    // CRM contacts/projects are shared business records, not owner-scoped
    // tables. Never invent a link to a missing row; callers still need the
    // appropriate administrative permission for these global records.
    if (input.linkedContactId) {
      const contact = await tx.contact.findUnique({
        where: { id: input.linkedContactId },
        select: { id: true },
      });
      if (!contact) throw Object.assign(new Error("Linked CRM contact was not found."), {
        code: "LINKED_CONTACT_NOT_FOUND",
      });
    }
    if (input.linkedProjectId) {
      const project = await tx.project.findUnique({
        where: { id: input.linkedProjectId },
        select: { id: true },
      });
      if (!project) throw Object.assign(new Error("Linked project was not found."), {
        code: "LINKED_PROJECT_NOT_FOUND",
      });
    }
    let linkedTaskId: string | null = null;
    if (input.syncCrmTask && !needsConfirm) {
      const crmTask = await tx.task.create({
        data: {
          title,
          description: input.description?.trim() || null,
          dueDate: dueAt,
          priority: input.priority ?? "medium",
          status: "open",
          assigneeId: input.userId,
          contactId: input.linkedContactId || null,
          relatedType: input.linkedProjectId ? "project" : "ai-task",
          relatedId: input.linkedProjectId || null,
        },
      });
      linkedTaskId = crmTask.id;
    }

    return tx.accountabilityCommitment.create({
      data: {
        userId: input.userId,
        agentIdentityId: identity.id,
        title,
        description: input.description?.trim() || "",
        stage: initialStage,
        ambiguityNote: input.ambiguityNote || null,
        requiresConfirmation: needsConfirm,
        confirmedAt: needsConfirm ? null : new Date(),
        confirmedById: needsConfirm ? null : input.userId,
        priority: input.priority ?? "medium",
        dueAt,
        reminderAt,
        linkedTaskId,
        linkedProjectId: input.linkedProjectId || null,
        linkedContactId: input.linkedContactId || null,
        meetingId: input.meetingId || null,
        sourceType: input.sourceType ?? "manual",
        sourceSegmentIds: JSON.stringify(input.sourceSegmentIds ?? []),
        sourceExcerpt: input.sourceExcerpt || null,
      },
    });
  });

  return toCommitmentView(created);
}

export async function listCommitments(input: {
  userId: string;
  stage?: CommitmentStage;
  onlyOpen?: boolean;
  now?: Date;
  limit?: number;
}): Promise<CommitmentView[]> {
  const now = input.now ?? new Date();
  const rows = await db.accountabilityCommitment.findMany({
    where: {
      userId: input.userId,
      ...(input.stage ? { stage: input.stage } : {}),
      ...(input.onlyOpen ? { stage: { notIn: ["closed", "cancelled"] } } : {}),
    },
    orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
    take: Math.min(200, Math.max(1, input.limit ?? 100)),
  });

  return rows.map((r) => toCommitmentView(r, now));
}

/**
 * Transitions a commitment across the closed-loop accountability workflow:
 * confirm, reschedule, snooze, delegate/wait_external, cancel, or complete (with mandatory evidence).
 */
export async function transitionCommitment(input: {
  userId: string;
  commitmentId: string;
  action:
    | "confirm"
    | "reschedule"
    | "snooze"
    | "delegate"
    | "cancel"
    | "complete";
  dueAt?: string | Date | null;
  reminderAt?: string | Date | null;
  snoozeUntil?: string | Date | null;
  waitingOnLabel?: string | null;
  delegatedToContactId?: string | null;
  completionEvidence?: string | null;
  syncCrmTask?: boolean;
}): Promise<CommitmentView | null> {
  const existing = await db.accountabilityCommitment.findFirst({
    where: { id: input.commitmentId, userId: input.userId },
  });
  if (!existing) return null;

  const now = new Date();

  if (input.action === "complete") {
    const evidence = input.completionEvidence?.trim() ?? "";
    if (evidence.length < 4) {
      throw Object.assign(
        new Error(
          "Reliable completion evidence or explicit confirmation note (>= 4 chars) is required before closing a commitment."
        ),
        { code: "EVIDENCE_REQUIRED" }
      );
    }

    const updated = await db.$transaction(async (tx) => {
      if (existing.linkedTaskId) {
        await tx.task.updateMany({
          where: { id: existing.linkedTaskId },
          data: { status: "done" },
        });
      }
      return tx.accountabilityCommitment.update({
        where: { id: existing.id },
        data: {
          stage: "closed",
          requiresConfirmation: false,
          completionEvidence: evidence,
          completedAt: now,
          completedById: input.userId,
        },
      });
    });

    return toCommitmentView(updated, now);
  }

  if (input.action === "confirm") {
    const dueAt = input.dueAt ? new Date(input.dueAt) : existing.dueAt;
    const reminderAt = input.reminderAt
      ? new Date(input.reminderAt)
      : dueAt
        ? new Date(dueAt.getTime() - 3600_000)
        : existing.reminderAt;

    const updated = await db.$transaction(async (tx) => {
      let linkedTaskId = existing.linkedTaskId;
      if ((input.syncCrmTask ?? true) && !linkedTaskId) {
        const crmTask = await tx.task.create({
          data: {
            title: existing.title,
            description: existing.description || null,
            dueDate: dueAt,
            priority: existing.priority,
            status: "open",
            assigneeId: input.userId,
            contactId: existing.linkedContactId,
            relatedType: existing.linkedProjectId ? "project" : "ai-task",
            relatedId: existing.linkedProjectId,
          },
        });
        linkedTaskId = crmTask.id;
      }

      return tx.accountabilityCommitment.update({
        where: { id: existing.id },
        data: {
          stage: dueAt ? "scheduled" : "monitoring",
          requiresConfirmation: false,
          ambiguityNote: null,
          confirmedAt: now,
          confirmedById: input.userId,
          dueAt,
          reminderAt,
          linkedTaskId,
        },
      });
    });

    return toCommitmentView(updated, now);
  }

  if (input.action === "snooze") {
    const snoozedUntil = input.snoozeUntil
      ? new Date(input.snoozeUntil)
      : new Date(now.getTime() + 24 * 3600_000);
    const updated = await db.accountabilityCommitment.update({
      where: { id: existing.id },
      data: {
        stage: "snoozed",
        snoozedUntil,
        reminderAt: snoozedUntil,
      },
    });
    return toCommitmentView(updated, now);
  }

  if (input.action === "reschedule") {
    if (!input.dueAt) throw new Error("New `dueAt` timestamp is required to reschedule.");
    const dueAt = new Date(input.dueAt);
    const reminderAt = input.reminderAt
      ? new Date(input.reminderAt)
      : new Date(dueAt.getTime() - 3600_000);

    const updated = await db.$transaction(async (tx) => {
      if (existing.linkedTaskId) {
        await tx.task.updateMany({
          where: { id: existing.linkedTaskId },
          data: { dueDate: dueAt },
        });
      }
      return tx.accountabilityCommitment.update({
        where: { id: existing.id },
        data: {
          stage: "scheduled",
          dueAt,
          reminderAt,
          snoozedUntil: null,
        },
      });
    });
    return toCommitmentView(updated, now);
  }

  if (input.action === "delegate") {
    const waitingOn = input.waitingOnLabel?.trim() || "External collaborator";
    const updated = await db.accountabilityCommitment.update({
      where: { id: existing.id },
      data: {
        stage: "waiting_external",
        waitingOnLabel: waitingOn,
        delegatedToContactId: input.delegatedToContactId || existing.delegatedToContactId,
      },
    });
    return toCommitmentView(updated, now);
  }

  // cancel
  const updated = await db.$transaction(async (tx) => {
    if (existing.linkedTaskId) {
      await tx.task.updateMany({
        where: { id: existing.linkedTaskId },
        data: { status: "cancelled" },
      });
    }
    return tx.accountabilityCommitment.update({
      where: { id: existing.id },
      data: { stage: "cancelled" },
    });
  });
  return toCommitmentView(updated, now);
}

/**
 * Evaluates due reminders at `now`, dispatches durable ALAMINN `Notification` records,
 * and increments `reminderCount` WITHOUT ever marking an overdue task complete.
 */
export async function processDueCommitmentReminders(input: {
  userId: string;
  now?: Date;
}): Promise<{ firedCount: number; firedCommitmentIds: string[] }> {
  const now = input.now ?? new Date();
  const dueCandidates = await db.accountabilityCommitment.findMany({
    where: {
      userId: input.userId,
      stage: { notIn: ["closed", "cancelled"] },
      reminderAt: { lte: now },
      OR: [{ lastRemindedAt: null }, { lastRemindedAt: { lt: new Date(now.getTime() - 15 * 60_000) } }],
    },
  });

  const firedCommitmentIds: string[] = [];
  for (const item of dueCandidates) {
    if (item.snoozedUntil && item.snoozedUntil.getTime() > now.getTime()) continue;
    await db.$transaction([
      db.notification.create({
        data: {
          type: "accountability_reminder",
          title: `Commitment Reminder: ${item.title}`,
          message: item.dueAt
            ? `Due ${item.dueAt.toISOString().slice(0, 16).replace("T", " ")} UTC — status remains open until verified.`
            : "Scheduled follow-up reminder from Alamin AI Accountability Engine.",
          link: "/admin/alamin-ai",
        },
      }),
      db.accountabilityCommitment.update({
        where: { id: item.id },
        data: {
          stage: item.stage === "waiting_external" ? "waiting_external" : "reminded",
          lastRemindedAt: now,
          reminderCount: { increment: 1 },
        },
      }),
    ]);
    firedCommitmentIds.push(item.id);
  }

  return { firedCount: firedCommitmentIds.length, firedCommitmentIds };
}

/**
 * Generates Daily & Weekly Accountability Briefings without inventing completion.
 */
export async function generateAccountabilityBriefing(input: {
  userId: string;
  horizon: "daily" | "weekly";
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const windowEnd = new Date(
    now.getTime() + (input.horizon === "weekly" ? 7 : 1) * 86_400_000
  );

  const all = await listCommitments({ userId: input.userId, now, limit: 200 });
  const open = all.filter((c) => c.stage !== "closed" && c.stage !== "cancelled");
  const overdue = open.filter((c) => c.isOverdue);
  const awaitingConfirmation = open.filter((c) => c.requiresConfirmation);
  const waitingExternal = open.filter((c) => c.stage === "waiting_external");
  const dueInWindow = open.filter(
    (c) =>
      !c.isOverdue &&
      c.dueAt !== null &&
      new Date(c.dueAt).getTime() <= windowEnd.getTime()
  );
  const recentlyClosed = all.filter(
    (c) =>
      c.stage === "closed" &&
      c.completedAt &&
      now.getTime() - new Date(c.completedAt).getTime() <=
        (input.horizon === "weekly" ? 7 : 1) * 86_400_000
  );

  return {
    horizon: input.horizon,
    generatedAt: now.toISOString(),
    counts: {
      totalOpen: open.length,
      overdue: overdue.length,
      dueInWindow: dueInWindow.length,
      awaitingConfirmation: awaitingConfirmation.length,
      waitingExternal: waitingExternal.length,
      recentlyClosed: recentlyClosed.length,
    },
    overdue,
    dueInWindow,
    awaitingConfirmation,
    waitingExternal,
    recentlyClosed,
  };
}
