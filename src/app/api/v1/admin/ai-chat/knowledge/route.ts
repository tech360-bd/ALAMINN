import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import {
  createAgentKnowledgeDocument,
  listAgentKnowledgeDocuments,
  MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH,
  MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH,
} from "@/lib/agent/knowledge";

export const dynamic = "force-dynamic";

const CreateKnowledgeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH).max(MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH),
  sourceLabel: z.string().trim().min(1).max(120).optional(),
  language: z.string().trim().min(1).max(16).optional(),
}).strict();

function response(success: boolean, message: string, data: unknown, errors: string[] = [], status = 200) {
  return NextResponse.json({ success, message, data: success ? data : null, meta: {}, errors }, { status });
}

function errorResponse(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "INVALID_AGENT_KNOWLEDGE") {
    return response(false, error instanceof Error ? error.message : "Invalid knowledge document.", null, ["invalid_request"], 400);
  }
  if (code === "AGENT_KNOWLEDGE_LIMIT") {
    return response(false, "Knowledge document limit reached. Remove a document before adding another.", null, ["knowledge_limit"], 409);
  }
  if (code === "AGENT_DISABLED") {
    return response(false, "The canonical Agent is disabled.", null, ["agent_unavailable"], 503);
  }
  return response(false, "Agent knowledge is temporarily unavailable.", null, ["knowledge_unavailable"], 503);
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  try {
    const documents = await listAgentKnowledgeDocuments(guard.session.userId);
    return response(true, "Private Agent knowledge loaded.", { documents });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  let body: unknown;
  try { body = await readBoundedJsonOrThrow(req); } catch {
    return response(false, "Invalid JSON.", null, ["invalid_json"], 400);
  }
  const parsed = CreateKnowledgeSchema.safeParse(body);
  if (!parsed.success) {
    return response(false, "Knowledge title or content is invalid.", null, ["invalid_request"], 400);
  }

  try {
    const document = await createAgentKnowledgeDocument({ ...parsed.data, userId: guard.session.userId });
    await writeAudit(guard.session, "agent.knowledge_created", "AgentKnowledgeDocument", document.id, {
      title: document.title,
      sourceLabel: document.sourceLabel,
      language: document.language,
      characters: document.content.length,
    });
    return response(true, "Reference document added to your private Agent knowledge.", { document }, [], 201);
  } catch (error) {
    return errorResponse(error);
  }
}
