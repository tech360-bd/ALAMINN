import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { describeProviders } from "@/lib/grid/provider-registry";
import { deriveCapabilityStatus, publicSummary } from "@/lib/grid/capability-status";
import { detectSandbox, describeLimits } from "@/lib/grid/sandbox";
import { AGENT_WORKFORCE, AGENT_COUNT } from "@/lib/grid/workforce";

/**
 * GET /api/v1/admin/intelligence-grid
 *
 * The executive overview. One request, because the overview is one screen and
 * eleven parallel fetches would make the page load in whatever order they finish.
 *
 * Every number here is a query result or a live probe. Where a number cannot be
 * known — because nothing has been configured or tested — it is reported as
 * null or as an explicit state, never as zero-with-a-green-tick. The distinction
 * between "no failures" and "no checks" is the whole point of an operations view.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.view");
  if (auth.denied) return auth.response;

  const [
    capabilities,
    taskCounts,
    providerChecks,
    sandboxPolicies,
    skills,
    integrations,
    recentTasks,
  ] = await Promise.all([
    db.gridCapability.findMany({ orderBy: [{ category: "asc" }, { key: "asc" }] }),
    db.gridTask.groupBy({ by: ["status"], _count: { _all: true } }),
    db.gridProviderHealth.findMany({
      orderBy: { checkedAt: "desc" },
      take: 200,
      select: { providerId: true, status: true, checkedAt: true, latencyMs: true, detail: true },
    }),
    db.gridSandboxPolicy.findMany({ orderBy: { name: "asc" } }),
    db.gridSkill.groupBy({ by: ["status"], _count: { _all: true } }),
    db.gridIntegration.findMany({ orderBy: { name: "asc" }, take: 50 }),
    db.gridTask.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        reference: true,
        title: true,
        status: true,
        createdAt: true,
        finishedAt: true,
      },
    }),
  ]);

  // Live provider view: configuration is read now, health is the latest recorded
  // observation. A provider with no observation is NOT_TESTED, not healthy.
  const latest = new Map<string, { status: string; checkedAt: Date; latencyMs: number | null; detail: string | null }>();
  for (const check of providerChecks) {
    if (!latest.has(check.providerId)) {
      latest.set(check.providerId, {
        status: check.status,
        checkedAt: check.checkedAt,
        latencyMs: check.latencyMs,
        detail: check.detail,
      });
    }
  }
  const providers = await describeProviders(latest);

  const sandbox = detectSandbox();
  const limits = describeLimits(sandbox);

  const taskTotal = taskCounts.reduce((sum, row) => sum + row._count._all, 0);
  const byStatus: Record<string, number> = {};
  for (const row of taskCounts) byStatus[row.status] = row._count._all;

  const capabilitySummary = publicSummary(capabilities);

  logger.info("grid.overview.read", { by: auth.session.email, role: auth.session.role });

  return NextResponse.json({
    success: true,
    message: "OK",
    data: {
      providers: {
        total: providers.length,
        configured: providers.filter((p) => p.configured).length,
        // The number that matters: adapters exist, but do any hold a credential?
        withCredentials: providers.filter((p) => p.keySource !== "none").length,
        items: providers.map((p) => ({
          id: p.id,
          name: p.name,
          configured: p.configured,
          keySource: p.keySource,
          keyHint: p.keyHint,
          health: p.health,
          lastCheck: p.lastCheck,
          rateLimitNote: p.rateLimitNote,
        })),
      },
      capabilities: {
        total: capabilities.length,
        available: capabilities.filter((c) => c.status === "AVAILABLE").length,
        notConfigured: capabilities.filter((c) => c.status === "NOT_CONFIGURED").length,
        notTested: capabilities.filter((c) => c.status === "NOT_TESTED").length,
        blocked: capabilities.filter((c) => c.status === "BLOCKED").length,
        failed: capabilities.filter((c) => c.status === "FAILED").length,
        publiclyAdvertisable: capabilitySummary.available,
        publicSentence: capabilitySummary.sentence,
        // Re-derive so the console and the database cannot silently disagree.
        drifted: capabilities
          .filter((c) => {
            const derived = deriveCapabilityStatus({
              providerMapped: Boolean(c.providerId),
              providerConfigured: providers.some((p) => p.id === c.providerId && p.configured),
              lastTestedAt: c.lastTestedAt,
              lastTestPassed: c.lastTestPassed,
              blockedReason: c.status === "BLOCKED" ? c.statusNote : null,
            });
            return derived !== c.status;
          })
          .map((c) => ({ key: c.key, stored: c.status })),
      },
      tasks: { total: taskTotal, byStatus, recent: recentTasks },
      workforce: {
        total: AGENT_COUNT,
        // An agent whose capability has no provider cannot run. Saying "15 agents"
        // without this count implies a working workforce.
        runnable: AGENT_WORKFORCE.filter((agent) => {
          const capability = capabilities.find((c) => c.key === agent.requiresCapability);
          return capability?.status === "AVAILABLE";
        }).length,
        slugs: AGENT_WORKFORCE.map((a) => a.slug),
      },
      sandbox: {
        kind: sandbox.kind,
        available: sandbox.available,
        evidence: sandbox.evidence,
        missing: sandbox.missing,
        limits,
        policies: sandboxPolicies,
      },
      skills: {
        total: skills.reduce((sum, row) => sum + row._count._all, 0),
        byStatus: Object.fromEntries(skills.map((row) => [row.status, row._count._all])),
      },
      integrations: integrations.map((i) => ({
        slug: i.slug,
        name: i.name,
        kind: i.kind,
        enabled: i.enabled,
        // Connected means a test passed, not that a URL was saved.
        connected: Boolean(i.lastTestPassedAt),
        lastTestedAt: i.lastTestedAt,
        lastTestError: i.lastTestError,
      })),
      generatedAt: new Date().toISOString(),
    },
    meta: { privileged: true },
    errors: [],
  });
}
