import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import {
  checkAdminRateLimit,
  fail,
  ok,
  readJson,
  writeAudit,
} from "@/lib/admin-api-server";
import { distillFromDatabase } from "@/lib/agent/hindsight";
import { saveAgentMemory } from "@/lib/agent/memory";
import { db } from "@/lib/db";
import { isSkillActive } from "@/lib/personal-intelligence/skill-registry";

export const dynamic = "force-dynamic";

const LessonSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(4000),
  relatedMemoryId: z.string().max(64).nullable().optional(),
});

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("distill") }),
  z.object({
    action: z.literal("apply"),
    lessons: z.array(LessonSchema).min(1).max(20),
  }),
]);

/**
 * POST { action: "distill" } — propose lessons from the caller's recent
 * AI task history. Read-only; nothing is persisted.
 * POST { action: "apply", lessons: [...] } — persist explicitly approved
 * lessons (create new memories, or append to a related owned memory).
 */
export async function POST(req: NextRequest) {
  const raw = await readJson(req);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return fail("Invalid hindsight payload.", ["invalid_request"], 400);
  }

  if (parsed.data.action === "distill") {
    const guard = await requirePermission(req, "ai_tasks.view");
    if (guard.denied) return guard.response;
    const rl = checkAdminRateLimit(`ai-hindsight:${guard.session.userId}`, 20, 60_000);
    if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);
    if (!(await isSkillActive("session-hindsight"))) return fail("This skill is turned off.", ["skill_disabled"], 403);
    const lessons = await distillFromDatabase(guard.session.userId);
    return ok({ lessons, count: lessons.length }, "Lesson proposals ready for review.");
  }

  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;
  const rl = checkAdminRateLimit(`ai-hindsight:${guard.session.userId}`, 20, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);
  if (!(await isSkillActive("session-hindsight"))) return fail("This skill is turned off.", ["skill_disabled"], 403);

  const userId = guard.session.userId;
  const today = new Date().toISOString().slice(0, 10);
  const results: Array<{
    title: string;
    outcome: "created" | "updated" | "error";
    memoryId?: string;
    error?: string;
  }> = [];

  for (const lesson of parsed.data.lessons) {
    try {
      if (lesson.relatedMemoryId) {
        const existing = await db.agentMemoryRecord.findFirst({
          where: { id: lesson.relatedMemoryId, userId },
          select: { id: true, content: true },
        });
        if (existing) {
          const merged = `${existing.content}\n\nHindsight addendum ${today}: ${lesson.content}`.slice(0, 4000);
          await db.agentMemoryRecord.update({
            where: { id: existing.id },
            data: { content: merged },
          });
          results.push({ title: lesson.title, outcome: "updated", memoryId: existing.id });
          continue;
        }
      }
      const memory = await saveAgentMemory({
        userId,
        title: lesson.title,
        content: lesson.content,
        source: "hindsight",
      });
      results.push({ title: lesson.title, outcome: "created", memoryId: memory.id });
    } catch (e) {
      results.push({
        title: lesson.title,
        outcome: "error",
        error: e instanceof Error ? e.message : "write_failed",
      });
    }
  }

  await writeAudit(guard.session, "agent.hindsight_applied", "AgentMemoryRecord", undefined, {
    applied: results.filter((r) => r.outcome !== "error").length,
    failed: results.filter((r) => r.outcome === "error").length,
  });

  return ok({ results }, "Approved lessons applied to agent memory.");
}
