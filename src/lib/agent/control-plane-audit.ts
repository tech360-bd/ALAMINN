import { db } from "@/lib/db";
import type { AgentAuditEvent } from "./control-plane";

/**
 * Durable, bounded audit records for the agent control plane.
 *
 * The actor relation is intentionally null because a control-plane actor can be
 * a specialist or another non-user principal. The verified actor identifier is
 * retained as bounded metadata instead of causing a foreign-key failure.
 * Tool arguments, credentials, model prompts, and external content are excluded.
 */
export async function recordAgentControlEvent(event: AgentAuditEvent): Promise<void> {
  const meta = JSON.stringify({
    actorId: event.actorId.slice(0, 191),
    category: event.category,
    tool: event.tool.slice(0, 191),
    resourceClass: event.resourceClass,
    outcome: event.outcome,
    code: event.code.slice(0, 180),
    durationMs: Math.max(0, Math.round(event.durationMs)),
  });
  await db.auditLog.create({
    data: {
      actorId: null,
      action: "agent.control_plane",
      resource: "agent_tool",
      resourceId: event.tool.slice(0, 191),
      meta,
    },
  });
}
