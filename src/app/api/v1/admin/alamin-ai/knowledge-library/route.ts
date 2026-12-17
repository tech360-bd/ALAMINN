import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  KNOWLEDGE_COLLECTIONS,
  KNOWLEDGE_SOURCE_TYPES,
  checkKnowledgeFreshness,
  ingestKnowledgeSource,
  resolveRagScorerMode,
  retrieveHybridKnowledge,
  rollbackKnowledgeSourceVersion,
  setRagScorerMode,
} from "@/lib/personal-intelligence/knowledge-library";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const IngestSchema = z.object({
  action: z.literal("ingest").default("ingest"),
  collection: z.enum(KNOWLEDGE_COLLECTIONS).default("private_owner"),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES).default("markdown"),
  title: z.string().trim().min(1).max(240),
  content: z.string().max(80_000).optional(),
  sourceUri: z.string().max(500).optional(),
  sourceOwner: z.string().max(160).optional(),
  license: z.string().max(120).optional(),
  freshnessDays: z.number().int().min(1).max(1825).optional(),
});

const RollbackSchema = z.object({
  action: z.literal("rollback"),
  sourceId: z.string().trim().min(1).max(191),
});

const ApproveQuarantineSchema = z.object({
  action: z.literal("approve_quarantined"),
  sourceId: z.string().trim().min(1).max(191),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const scorerParam = url.searchParams.get("scorer");
  const scorerOverride =
    scorerParam === "256d" || scorerParam === "48d" ? scorerParam : undefined;
  const isOwner = isPrivilegedRole(guard.session.role);
  const requestedBoundary =
    url.searchParams.get("boundary") === "public_visitor" ? "public_visitor" : "private_owner";
  const boundary = isOwner ? requestedBoundary : "public_visitor";

  const [sources, activeScorerMode] = await Promise.all([
    checkKnowledgeFreshness(guard.session.userId),
    resolveRagScorerMode(),
  ]);
  const ragPreview = q
    ? await retrieveHybridKnowledge({
        query: q,
        trustBoundary: boundary,
        userId: guard.session.userId,
        maxResults: 5,
        scorerMode: scorerOverride,
      })
    : null;

  return ok({ sources, activeScorerMode, ragPreview });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-knowledge-lib:${guard.session.userId}`, 30, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson<Record<string, unknown>>(req);
  if (!raw) return fail("Invalid JSON payload.", ["invalid_json"], 400);

  const isOwner = isPrivilegedRole(guard.session.role);
  const canSecurityAdmin = isOwner && hasPermission(guard.session.role, "security_settings.update");

  if (raw.action === "set_scorer_mode") {
    if (!canSecurityAdmin) {
      return fail(
        "Changing the global RAG scorer mode requires OWNER or SUPER_ADMIN privileges (security_settings.update).",
        ["forbidden"],
        403
      );
    }
    const mode = raw.mode === "256d" ? "256d" : raw.mode === "48d" ? "48d" : null;
    if (!mode) return fail("Invalid scorer mode (`48d` or `256d` required).", ["invalid_mode"], 400);
    const updatedMode = await setRagScorerMode({ mode, actorId: guard.session.userId });
    await writeAudit(
      guard.session,
      "knowledge_library.set_scorer_mode",
      "Setting",
      "alamin.pi.rag_scorer_mode",
      updatedMode
    );
    return ok({ scorer: updatedMode }, `RAG scorer mode set to ${mode}.`);
  }

  if (raw.action === "rollback") {
    const parsed = RollbackSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid rollback request.", ["invalid_rollback"], 400);
    try {
      const rolled = await rollbackKnowledgeSourceVersion({
        userId: guard.session.userId,
        sourceId: parsed.data.sourceId,
      });
      await writeAudit(
        guard.session,
        "knowledge_library.rollback",
        "KnowledgeSourceRecord",
        rolled.id,
        { version: rolled.version }
      );
      return ok({ source: rolled }, "Knowledge source rolled back to previous snapshot.");
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Rollback failed.", ["rollback_failed"], 400);
    }
  }

  if (raw.action === "approve_quarantined") {
    if (!canSecurityAdmin) {
      return fail(
        "Approving quarantined knowledge sources requires OWNER or SUPER_ADMIN privileges.",
        ["forbidden"],
        403
      );
    }
    const parsed = ApproveQuarantineSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid sourceId.", ["invalid_source"], 400);
    const updated = await db.knowledgeSourceRecord.updateMany({
      where: { id: parsed.data.sourceId, userId: guard.session.userId },
      data: {
        pipelineStage: "published",
        trustLevel: "owner_verified",
        lastVerifiedAt: new Date(),
      },
    });
    if (updated.count === 0) return fail("Knowledge source not found.", ["not_found"], 404);
    await writeAudit(
      guard.session,
      "knowledge_library.approve_quarantined",
      "KnowledgeSourceRecord",
      parsed.data.sourceId
    );
    return ok({ approved: true }, "Quarantined source explicitly approved by owner.");
  }

  const parsed = IngestSchema.safeParse({ ...raw, action: "ingest" });
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid knowledge ingestion payload.",
      ["invalid_ingest"],
      400
    );
  }
  if (parsed.data.collection === "private_owner" && !isOwner) {
    return fail(
      "Ingesting into the private_owner collection requires OWNER or SUPER_ADMIN privileges.",
      ["forbidden"],
      403
    );
  }

  try {
    const outcome = await ingestKnowledgeSource({
      userId: guard.session.userId,
      ...parsed.data,
    });
    await writeAudit(
      guard.session,
      "knowledge_library.ingest",
      "KnowledgeSourceRecord",
      outcome.source.id,
      {
        collection: outcome.source.collection,
        quarantined: outcome.quarantined,
        deduplicated: outcome.deduplicated,
        version: outcome.source.version,
      }
    );
    return ok(
      outcome,
      outcome.quarantined
        ? "Source ingested into QUARANTINE due to prompt-injection/safety scan flags."
        : outcome.deduplicated
          ? "Identical source already indexed (deduplicated)."
          : "Knowledge source indexed and published.",
      {},
      201
    );
  } catch (e) {
    const code = (e as { code?: string })?.code || "ingest_failed";
    return fail(e instanceof Error ? e.message : "Ingestion failed.", [code], 400);
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) return fail("Missing `id` query parameter.", ["missing_id"], 400);

  const deleted = await db.knowledgeSourceRecord.deleteMany({
    where: { id, OR: [{ userId: guard.session.userId }, { collection: "public" }] },
  });
  if (deleted.count === 0) return fail("Source not found.", ["not_found"], 404);

  await writeAudit(guard.session, "knowledge_library.delete", "KnowledgeSourceRecord", id);
  return ok({ deleted: true }, "Knowledge source deleted.");
}
