import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { ok, fail } from "@/lib/admin-api-server";
import { getWorkforceMetrics, getWorkforceDomainSummary } from "@/lib/agent/workforce-metrics";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/ai-workforce/metrics
 *
 * Authenticated per-agent performance counters for the 25-specialist AI
 * Workforce. Reads only persisted AiTask rows; nothing is estimated.
 * Use ?agent=<id> for a single agent, and ?summary=domains for domain rollups.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const requested = req.nextUrl.searchParams.get("agent");
  const summary = req.nextUrl.searchParams.get("summary");

  try {
    if (summary === "domains") {
      const domains = await getWorkforceDomainSummary();
      return ok({ domains }, "Workforce domain summary loaded.");
    }
    if (requested !== null) {
      const agent = await getWorkforceMetrics(requested);
      if (agent.length === 0) {
        return fail("Unknown workforce agent.", ["unknown_agent"], 404);
      }
      return ok({ agent: agent[0] }, "Workforce agent metrics loaded.");
    }
    const agents = await getWorkforceMetrics();
    return ok({ agents }, "Workforce metrics loaded.");
  } catch {
    return fail("Workforce metrics could not be loaded.", ["metrics_unavailable"], 503);
  }
}
