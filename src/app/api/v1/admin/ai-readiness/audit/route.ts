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
import {
  fetchAiReadinessInputs,
  normalizeAuditDomain,
  scoreAiReadiness,
} from "@/lib/ai/ai-readiness-audit";
import { isSkillActive } from "@/lib/personal-intelligence/skill-registry";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  domain: z.string().trim().max(253).optional(),
});

/**
 * POST — zero-key AI-readiness audit for a public domain.
 * Read-only and spend-free by design: fetches five public files and
 * scores them deterministically. Permission: ai_tasks.view.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`ai-readiness:${guard.session.userId}`, 10, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);
  if (!(await isSkillActive("ai-visibility-audit"))) return fail("This skill is turned off.", ["skill_disabled"], 403);

  const parsed = BodySchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return fail("Invalid audit payload.", ["invalid_request"], 400);
  }

  const domain = normalizeAuditDomain(parsed.data.domain ?? "alaminn.info");
  if (!domain) {
    return fail("Domain must be a public domain name.", ["invalid_domain"], 400);
  }

  const inputs = await fetchAiReadinessInputs(domain);
  const report = scoreAiReadiness(inputs, new Date().toISOString());

  await writeAudit(guard.session, "ai_readiness.audit_run", "AiReadinessAudit", domain, {
    score: report.score,
  });

  return ok(report, `AI-readiness score ${report.score}/100 for ${domain}.`);
}
