import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { listAgentMemories, MAX_AGENT_MEMORY_CONTENT_LENGTH, saveAgentMemory } from "@/lib/agent/memory";

export const dynamic = "force-dynamic";

const CreateMemorySchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(MAX_AGENT_MEMORY_CONTENT_LENGTH),
}).strict();

function response(success: boolean, message: string, data: unknown, errors: string[] = [], status = 200) {
  return NextResponse.json({ success, message, data: success ? data : null, meta: {}, errors }, { status });
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;
  try {
    const memories = await listAgentMemories(guard.session.userId);
    return response(true, "Saved Agent memories loaded.", { memories });
  } catch {
    return response(false, "Unable to load saved Agent memories.", null, ["memory_unavailable"], 503);
  }
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  let body: unknown;
  try { body = await readBoundedJsonOrThrow(req); } catch {
    return response(false, "Invalid JSON.", null, ["invalid_json"], 400);
  }
  const parsed = CreateMemorySchema.safeParse(body);
  if (!parsed.success) {
    return response(false, "Memory title or content is invalid.", null, ["invalid_request"], 400);
  }

  try {
    const memory = await saveAgentMemory({ ...parsed.data, userId: guard.session.userId, source: "user" });
    await writeAudit(guard.session, "agent.memory_created", "AgentMemoryRecord", memory.id, { source: "user" });
    return response(true, "Memory saved for your ALAMINN Agent.", { memory }, [], 201);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "AGENT_MEMORY_LIMIT") return response(false, "Memory limit reached. Remove an old memory before saving another.", null, ["memory_limit"], 409);
    if (code === "INVALID_AGENT_MEMORY") return response(false, error instanceof Error ? error.message : "Invalid memory.", null, ["invalid_request"], 400);
    if (code === "AGENT_DISABLED") return response(false, "The canonical Agent is disabled.", null, ["agent_unavailable"], 503);
    return response(false, "Unable to save Agent memory.", null, ["memory_unavailable"], 503);
  }
}
