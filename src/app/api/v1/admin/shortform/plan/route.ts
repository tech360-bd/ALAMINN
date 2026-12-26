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
import { parseSrt, planShortformClips } from "@/lib/ai/shortform-planner";

export const dynamic = "force-dynamic";

const BodySchema = z
  .object({
    transcript: z.string().min(1).max(500_000),
    maxClips: z.number().int().min(1).max(20).optional(),
    minDurationSec: z.number().int().min(5).max(300).optional(),
    maxDurationSec: z.number().int().min(10).max(600).optional(),
  })
  .refine(
    (v) =>
      v.minDurationSec === undefined ||
      v.maxDurationSec === undefined ||
      v.minDurationSec <= v.maxDurationSec,
    { message: "minDurationSec must be <= maxDurationSec" },
  );

/**
 * POST — plan short-form clip candidates from an SRT transcript.
 * Planning only: nothing is rendered, uploaded, or posted. Permission:
 * ai_tasks.view. Zero spend, deterministic scoring.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`shortform-plan:${guard.session.userId}`, 10, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const parsed = BodySchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return fail("Invalid planner payload.", ["invalid_request"], 400);
  }

  const cues = parseSrt(parsed.data.transcript);
  if (cues.length === 0) {
    return fail("No timed cues found. Paste a valid SRT transcript.", ["no_cues"], 400);
  }

  const clips = planShortformClips(cues, {
    maxClips: parsed.data.maxClips,
    minDurationSec: parsed.data.minDurationSec,
    maxDurationSec: parsed.data.maxDurationSec,
  });

  const totalDurationSec =
    cues.length > 0
      ? Math.round(((cues[cues.length - 1].endMs - cues[0].startMs) / 1000) * 10) / 10
      : 0;

  await writeAudit(guard.session, "shortform.plan_run", "ShortformPlanner", undefined, {
    cueCount: cues.length,
    clipCount: clips.length,
  });

  return ok(
    { clips, cueCount: cues.length, totalDurationSec },
    `${clips.length} clip candidate(s) planned from ${cues.length} cues.`,
  );
}
