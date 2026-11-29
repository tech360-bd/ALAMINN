import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { deleteAgentMemory } from "@/lib/agent/memory";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function response(success: boolean, message: string, data: unknown, errors: string[] = [], status = 200) {
  return NextResponse.json({ success, message, data: success ? data : null, meta: {}, errors }, { status });
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;
  const { id } = await context.params;
  try {
    const deleted = await deleteAgentMemory(guard.session.userId, id);
    if (!deleted) return response(false, "Saved memory not found.", null, ["not_found"], 404);
    await writeAudit(guard.session, "agent.memory_deleted", "AgentMemoryRecord", id);
    return response(true, "Saved Agent memory deleted.", { id });
  } catch {
    return response(false, "Unable to delete Agent memory.", null, ["memory_unavailable"], 503);
  }
}
