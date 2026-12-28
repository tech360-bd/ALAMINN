import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission, type Session } from "@/lib/auth";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { readBoundedFormData } from "@/lib/http/bounded-body";
import {
  extractKnowledgeDocument,
  KnowledgeDocumentExtractionError,
  MAX_KNOWLEDGE_FILE_BYTES,
} from "@/lib/personal-intelligence/document-ingestion";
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
export const runtime = "nodejs";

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

function formText(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function fileIngestFailure(error: unknown) {
  if (error instanceof KnowledgeDocumentExtractionError) {
    return fail(error.message, [error.code], error.status);
  }
  if ((error as { code?: string })?.code === "OWNER_AUTH_REQUIRED") {
    return fail("An authenticated owner is required for this ingestion.", ["forbidden"], 403);
  }
  return fail("Document ingestion failed.", ["ingest_failed"], 500);
}

async function handleKnowledgeFileIngest(req: NextRequest, session: Session) {
  const isOwner = isPrivilegedRole(session.role);
  const userId = session.userId;
  if (!isOwner) {
    return fail(
      "Knowledge file ingestion requires OWNER or SUPER_ADMIN privileges.",
      ["forbidden"],
      403
    );
  }
  const parsedForm = await readBoundedFormData(req, MAX_KNOWLEDGE_FILE_BYTES + 64 * 1024);
  if (!parsedForm.ok) {
    return fail("Invalid or oversized multipart request.", [parsedForm.code], parsedForm.status);
  }
  const form = parsedForm.value;
  const file = form.get("file");
  if (!(file instanceof File)) {
    return fail("No file uploaded. Use a multipart form with a 'file' field.", ["missing_file"], 400);
  }
  if (file.size === 0) return fail("Uploaded file is empty.", ["empty_file"], 400);
  if (file.size > MAX_KNOWLEDGE_FILE_BYTES) {
    return fail("Uploaded file exceeds the 10 MB limit.", ["file_too_large"], 413);
  }

  const collection = z.enum(KNOWLEDGE_COLLECTIONS).safeParse(form.get("collection") || "private_owner");
  if (!collection.success) return fail("Invalid knowledge collection.", ["invalid_collection"], 400);

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const extracted = await extractKnowledgeDocument({
      buffer,
      mimeType: file.type || "application/octet-stream",
      fileName: file.name || "upload",
    });
    // Images never reach this branch: extraction fails explicitly with
    // OCR_UNAVAILABLE until a real OCR service is configured.
    if (extracted.format === "image") {
      throw new KnowledgeDocumentExtractionError(
        "Image OCR is not configured.",
        "OCR_UNAVAILABLE",
        503
      );
    }
    const fallbackTitle = (file.name || "Uploaded document")
      .replace(/\.[^.]+$/, "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, 240);
    const freshnessRaw = formText(form, "freshnessDays");
    const freshnessDays = freshnessRaw ? Number(freshnessRaw) : undefined;
    if (freshnessDays !== undefined && (!Number.isInteger(freshnessDays) || freshnessDays < 1 || freshnessDays > 1825)) {
      return fail("freshnessDays must be an integer between 1 and 1825.", ["invalid_freshness"], 400);
    }
    const parsed = IngestSchema.safeParse({
      action: "ingest",
      collection: collection.data,
      sourceType: extracted.format,
      title: formText(form, "title") || fallbackTitle || "Uploaded document",
      sourceUri: formText(form, "sourceUri"),
      sourceOwner: formText(form, "sourceOwner"),
      license: formText(form, "license"),
      freshnessDays,
    });
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message || "Invalid knowledge ingestion payload.",
        ["invalid_ingest"],
        400
      );
    }

    const outcome = await ingestKnowledgeSource({
      userId,
      ...parsed.data,
      // HTML is indexed as inert plain text, but its original bounded markup
      // is scanned first so removing a script cannot hide a poisoning payload.
      content: extracted.text,
      contentAlreadyExtracted: true,
      poisoningScanText: extracted.format === "html" ? extracted.rawText : undefined,
      documentMetadata: extracted.metadata,
    });
    await writeAudit(session, "knowledge_library.file_ingest", "KnowledgeSourceRecord", outcome.source.id, {
      collection: outcome.source.collection,
      format: extracted.format,
      bytes: extracted.metadata.sizeBytes,
      sha256: extracted.metadata.sha256,
      quarantined: outcome.quarantined,
      deduplicated: outcome.deduplicated,
      version: outcome.source.version,
    });
    return ok(
      { ...outcome, extraction: { format: extracted.format, metadata: extracted.metadata } },
      outcome.quarantined
        ? "Document extracted and quarantined by the knowledge poisoning scan."
        : outcome.deduplicated
          ? "Identical extracted document already indexed (deduplicated)."
          : "Document extracted, chunked and indexed.",
      {},
      201
    );
  } catch (error) {
    return fileIngestFailure(error);
  }
}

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
    checkKnowledgeFreshness(guard.session.userId, boundary),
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

  const isOwner = isPrivilegedRole(guard.session.role);
  const canSecurityAdmin = isOwner && hasPermission(guard.session.role, "security_settings.update");
  if (req.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
    return handleKnowledgeFileIngest(req, guard.session);
  }

  const raw = await readJson<Record<string, unknown>>(req);
  if (!raw) return fail("Invalid JSON payload.", ["invalid_json"], 400);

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
    if (!isOwner) {
      return fail(
        "Rolling back Knowledge Library sources requires OWNER or SUPER_ADMIN privileges.",
        ["forbidden"],
        403
      );
    }
    const parsed = RollbackSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid rollback request.", ["invalid_rollback"], 400);
    const source = await db.knowledgeSourceRecord.findUnique({
      where: { id: parsed.data.sourceId },
      select: { userId: true, collection: true },
    });
    if (!source) return fail("Knowledge source not found.", ["not_found"], 404);
    const canRollback =
      source.userId === guard.session.userId ||
      (source.collection === "public" && source.userId === null);
    if (!canRollback) {
      return fail("You are not allowed to roll back this knowledge source.", ["forbidden"], 403);
    }
    try {
      const rolled = await rollbackKnowledgeSourceVersion({
        userId: guard.session.userId,
        sourceId: parsed.data.sourceId,
        allowPublic: true,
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
  if (parsed.data.collection !== "private_owner" && !isOwner) {
    return fail(
      "Publishing to the public or operational collection requires OWNER or SUPER_ADMIN privileges.",
      ["forbidden"],
      403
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

  const source = await db.knowledgeSourceRecord.findUnique({
    where: { id },
    select: { collection: true, userId: true, accessPolicy: true },
  });
  if (!source) return fail("Source not found.", ["not_found"], 404);

  const isOwner = isPrivilegedRole(guard.session.role);
  const ownsSource = source.userId === guard.session.userId;
  const isSystemPublic =
    source.collection === "public" &&
    source.userId === null &&
    source.accessPolicy === "public_read";
  const ownsPrivateSource =
    source.collection === "private_owner" && ownsSource;
  // Privilege grants administration of the caller's own Knowledge Library, not
  // unrestricted access to every owner's records. System-wide public sources
  // are the only exception; private and other-owner records stay isolated.
  const canDelete = isOwner ? ownsSource || isSystemPublic : ownsPrivateSource;
  if (!canDelete) {
    return fail("You are not allowed to delete this knowledge source.", ["forbidden"], 403);
  }

  const deleted = await db.knowledgeSourceRecord.deleteMany({
    where: {
      id,
      ...(isOwner
        ? {
            OR: [
              { userId: guard.session.userId },
              { collection: "public", userId: null, accessPolicy: "public_read" },
            ],
          }
        : { userId: guard.session.userId, collection: "private_owner" }),
    },
  });
  if (deleted.count === 0) return fail("Source not found.", ["not_found"], 404);

  await writeAudit(guard.session, "knowledge_library.delete", "KnowledgeSourceRecord", id);
  return ok({ deleted: true }, "Knowledge source deleted.");
}
