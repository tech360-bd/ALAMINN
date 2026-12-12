import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  EPISTEMIC_KINDS,
  MEMORY_ACCESS_SCOPES,
  MEMORY_RETENTION_POLICIES,
  MEMORY_SOURCE_TYPES,
  PERSONAL_MEMORY_TYPES,
  createPersonalMemory,
  deletePersonalMemory,
  listPersonalMemories,
  updatePersonalMemory,
} from "@/lib/personal-intelligence/memory-engine";

export const dynamic = "force-dynamic";

const CreateMemorySchema = z.object({
  memoryType: z.enum(PERSONAL_MEMORY_TYPES),
  epistemicKind: z.enum(EPISTEMIC_KINDS).default("fact"),
  title: z.string().trim().min(1).max(240),
  content: z.string().trim().min(1).max(12_000),
  sourceType: z.enum(MEMORY_SOURCE_TYPES).optional(),
  sourceRef: z.string().max(240).nullable().optional(),
  confidence: z.number().min(0).max(1).optional(),
  explicitHumanVerification: z.boolean().optional(),
  accessScope: z.enum(MEMORY_ACCESS_SCOPES).optional(),
  relatedProjectId: z.string().max(191).nullable().optional(),
  relatedContactId: z.string().max(191).nullable().optional(),
  relatedMeetingId: z.string().max(191).nullable().optional(),
  retentionPolicy: z.enum(MEMORY_RETENTION_POLICIES).optional(),
  expiresAt: z.string().nullable().optional(),
});

const UpdateMemorySchema = z.object({
  memoryId: z.string().trim().min(1).max(191),
  title: z.string().trim().min(1).max(240).optional(),
  content: z.string().trim().min(1).max(12_000).optional(),
  epistemicKind: z.enum(EPISTEMIC_KINDS).optional(),
  confirmAsVerified: z.boolean().optional(),
  accessScope: z.enum(MEMORY_ACCESS_SCOPES).optional(),
  retentionPolicy: z.enum(MEMORY_RETENTION_POLICIES).optional(),
  correctionNote: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const memoryType = url.searchParams.get("memoryType") || undefined;
  const epistemicKind = url.searchParams.get("epistemicKind") || undefined;
  const q = url.searchParams.get("q") || undefined;

  const memories = await listPersonalMemories({
    userId: guard.session.userId,
    memoryType: PERSONAL_MEMORY_TYPES.includes(memoryType as never)
      ? (memoryType as (typeof PERSONAL_MEMORY_TYPES)[number])
      : undefined,
    epistemicKind: EPISTEMIC_KINDS.includes(epistemicKind as never)
      ? (epistemicKind as (typeof EPISTEMIC_KINDS)[number])
      : undefined,
    query: q,
    limit: 100,
  });

  return ok({ memories }, "Personal memories loaded.");
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-memory:${guard.session.userId}`, 40, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson(req);
  const parsed = CreateMemorySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid memory payload.",
      ["invalid_memory"],
      400
    );
  }

  try {
    const memory = await createPersonalMemory({
      userId: guard.session.userId,
      ...parsed.data,
    });
    await writeAudit(guard.session, "personal_memory.create", "PersonalMemoryItem", memory.id, {
      memoryType: memory.memoryType,
      epistemicKind: memory.epistemicKind,
      verifiedByUser: memory.verifiedByUser,
    });
    return ok({ memory }, "Personal memory saved.", {}, 201);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed to save memory.", ["save_failed"], 400);
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.update");
  if (guard.denied) return guard.response;

  const raw = await readJson(req);
  const parsed = UpdateMemorySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid memory update.",
      ["invalid_update"],
      400
    );
  }

  try {
    const updated = await updatePersonalMemory({
      userId: guard.session.userId,
      ...parsed.data,
    });
    if (!updated) return fail("Memory item not found.", ["not_found"], 404);

    await writeAudit(guard.session, "personal_memory.update", "PersonalMemoryItem", updated.id, {
      epistemicKind: updated.epistemicKind,
      verifiedByUser: updated.verifiedByUser,
    });
    return ok({ memory: updated }, "Personal memory updated.");
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed to update memory.", ["update_failed"], 400);
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const memoryId = url.searchParams.get("id")?.trim();
  const hardDelete = url.searchParams.get("hard") === "1";
  if (!memoryId) return fail("Missing `id` query parameter.", ["missing_id"], 400);

  const deleted = await deletePersonalMemory({
    userId: guard.session.userId,
    memoryId,
    hardDelete,
  });
  if (!deleted) return fail("Memory item not found.", ["not_found"], 404);

  await writeAudit(guard.session, "personal_memory.delete", "PersonalMemoryItem", memoryId, {
    hardDelete,
  });
  return ok({ deleted: true }, "Personal memory deleted.");
}
