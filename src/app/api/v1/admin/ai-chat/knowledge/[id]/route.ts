import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import {
  deleteAgentKnowledgeDocument,
  getAgentKnowledgeDocument,
  MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH,
  MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH,
  updateAgentKnowledgeDocument,
} from "@/lib/agent/knowledge";

export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

const UpdateKnowledgeSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  content: z.string().trim().min(MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH).max(MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH).optional(),
  sourceLabel: z.string().trim().min(1).max(120).optional(),
  language: z.string().trim().min(1).max(16).optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: "Provide at least one knowledge field to update.",
});

function response(success: boolean, message: string, data: unknown, errors: string[] = [], status = 200) {
  return NextResponse.json({ success, message, data: success ? data : null, meta: {}, errors }, { status });
}

function errorResponse(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "INVALID_AGENT_KNOWLEDGE") {
    return response(false, error instanceof Error ? error.message : "Invalid knowledge document.", null, ["invalid_request"], 400);
  }
  if (code === "AGENT_DISABLED") {
    return response(false, "The canonical Agent is disabled.", null, ["agent_unavailable"], 503);
  }
  return response(false, "Agent knowledge is temporarily unavailable.", null, ["knowledge_unavailable"], 503);
}

function notFound() {
  return response(false, "Knowledge document not found.", null, ["not_found"], 404);
}

export async function GET(req: NextRequest, context: RouteContext) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  const { id } = await context.params;
  try {
    const document = await getAgentKnowledgeDocument(guard.session.userId, id);
    if (!document) return notFound();
    return response(true, "Knowledge document loaded.", { document });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const guard = await requirePermission(req, "ai_tasks.update");
  if (guard.denied) return guard.response;
  const { id } = await context.params;
  let body: unknown;
  try { body = await readBoundedJsonOrThrow(req); } catch {
    return response(false, "Invalid JSON.", null, ["invalid_json"], 400);
  }
  const parsed = UpdateKnowledgeSchema.safeParse(body);
  if (!parsed.success) {
    return response(false, "Knowledge document update is invalid.", null, ["invalid_request"], 400);
  }

  try {
    const document = await updateAgentKnowledgeDocument({ ...parsed.data, userId: guard.session.userId, documentId: id });
    if (!document) return notFound();
    await writeAudit(guard.session, "agent.knowledge_updated", "AgentKnowledgeDocument", id, {
      fields: Object.keys(parsed.data),
      characters: document.content.length,
    });
    return response(true, "Knowledge document updated.", { document });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;
  const { id } = await context.params;
  try {
    const existing = await getAgentKnowledgeDocument(guard.session.userId, id);
    if (!existing) return notFound();
    const deleted = await deleteAgentKnowledgeDocument(guard.session.userId, id);
    if (!deleted) return notFound();
    await writeAudit(guard.session, "agent.knowledge_deleted", "AgentKnowledgeDocument", id, {
      title: existing.title,
      sourceLabel: existing.sourceLabel,
    });
    return response(true, "Knowledge document deleted.", { id });
  } catch (error) {
    return errorResponse(error);
  }
}
