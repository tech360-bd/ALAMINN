import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeGridAudit } from "@/lib/grid/audit";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import {
  deriveCapabilityStatus,
  isCapabilityStatus,
  type CapabilityStatus,
} from "@/lib/grid/capability-status";
import { describeProviders, resolveCapabilityProvider } from "@/lib/grid/provider-registry";

/**
 * GET  /api/v1/admin/intelligence-grid/capabilities  — the matrix
 * POST /api/v1/admin/intelligence-grid/capabilities  — record a test result
 *
 * The POST is not a general-purpose status editor. It accepts a *test result*,
 * writes it, and then re-derives the capability's status from that result plus
 * the live provider configuration. An operator cannot set AVAILABLE; they can
 * only report what a test observed, and the derivation decides.
 *
 * That inversion is the entire safeguard. If the endpoint accepted a status, a
 * determined operator could mark everything green before a demo. Because it
 * accepts an observation, the worst they can do is record a false observation —
 * which is auditable, attributable and falsifiable, unlike a status field.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.view");
  if (auth.denied) return auth.response;

  const [capabilities, latestChecks] = await Promise.all([
    db.gridCapability.findMany({ orderBy: [{ category: "asc" }, { key: "asc" }] }),
    db.gridProviderHealth.findMany({
      orderBy: { checkedAt: "desc" },
      take: 200,
      select: { providerId: true, status: true, checkedAt: true, latencyMs: true, detail: true },
    }),
  ]);

  const latest = new Map<string, { status: string; checkedAt: Date; latencyMs: number | null; detail: string | null }>();
  for (const check of latestChecks) {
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

  return NextResponse.json({
    success: true,
    message: "OK",
    data: {
      items: capabilities.map((c) => {
        // Live derivation: what the evidence supports right now. Shown beside the
        // stored value so a drift is visible rather than silent.
        const liveProvider = resolveCapabilityProvider(c.key, providers);
        const derived = deriveCapabilityStatus({
          providerMapped: Boolean(c.providerId) || Boolean(liveProvider),
          providerConfigured: Boolean(liveProvider?.configured),
          lastTestedAt: c.lastTestedAt,
          lastTestPassed: c.lastTestPassed,
          blockedReason: c.status === "BLOCKED" ? c.statusNote : null,
        });
        return {
          key: c.key,
          label: c.label,
          category: c.category,
          description: c.description,
          storedStatus: c.status,
          derivedStatus: derived,
          drifted: derived !== c.status,
          providerId: liveProvider?.id ?? c.providerId,
          providerConfigured: Boolean(liveProvider?.configured),
          statusNote: c.statusNote,
          lastTestedAt: c.lastTestedAt,
          lastTestPassed: c.lastTestPassed,
          publiclyListed: c.publiclyListed,
        };
      }),
      providers: providers.map((p) => ({ id: p.id, name: p.name, configured: p.configured, health: p.health })),
    },
    meta: { privileged: true },
    errors: [],
  });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.operate");
  if (auth.denied) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid JSON body.", data: null, meta: {}, errors: ["invalid_json"] },
      { status: 400 },
    );
  }

  const key = String(body.key ?? "").trim();
  if (!key) {
    return NextResponse.json(
      { success: false, message: "A capability key is required.", data: null, meta: {}, errors: ["key_required"] },
      { status: 422 },
    );
  }

  const capability = await db.gridCapability.findUnique({ where: { key } });
  if (!capability) {
    return NextResponse.json(
      { success: false, message: "No such capability.", data: null, meta: {}, errors: ["not_found"] },
      { status: 404 },
    );
  }

  // ── Blocking and listing are direct edits, and they are downgrades ────────
  // Both can only reduce what is claimed, so they do not need a test.
  let handled = false;
  const data: Record<string, unknown> = {};

  if (body.blockedReason !== undefined) {
    const reason = String(body.blockedReason ?? "").trim();
    data.status = reason ? "BLOCKED" : "NOT_CONFIGURED";
    data.statusNote = reason || null;
    handled = true;
  }
  if (body.publiclyListed !== undefined) {
    data.publiclyListed = body.publiclyListed === true;
    handled = true;
  }

  // ── A test result re-derives the status ───────────────────────────────────
  if (body.recordTest !== undefined) {
    const passed = body.recordTest === true;
    const detail = String(body.testDetail ?? "").trim();

    // A "pass" with no detail is an assertion, not an observation.
    if (passed && detail.length < 10) {
      return NextResponse.json(
        {
          success: false,
          message: "A passing test must describe what was observed, in at least 10 characters.",
          data: null,
          meta: {},
          errors: ["test_detail_required"],
        },
        { status: 422 },
      );
    }

    data.lastTestedAt = new Date();
    data.lastTestPassed = passed;
    handled = true;

    // Re-derive from the new observation plus live configuration.
    const latestChecks = await db.gridProviderHealth.findMany({
      orderBy: { checkedAt: "desc" },
      take: 200,
      select: { providerId: true, status: true, checkedAt: true, latencyMs: true, detail: true },
    });
    const latest = new Map<
      string,
      { status: string; checkedAt: Date; latencyMs: number | null; detail: string | null }
    >();
    for (const check of latestChecks) {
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
    const liveProvider = resolveCapabilityProvider(key, providers);

    const derived: CapabilityStatus = deriveCapabilityStatus({
      providerMapped: Boolean(capability.providerId) || Boolean(liveProvider),
      providerConfigured: Boolean(liveProvider?.configured),
      lastTestedAt: new Date(),
      lastTestPassed: passed,
      // A block set earlier survives a passing test: the licence does not care
      // that the code works.
      blockedReason: capability.status === "BLOCKED" ? capability.statusNote : null,
    });
    data.status = derived;
  }

  if (body.status !== undefined && !handled) {
    // An explicit status is accepted only for downgrades. This keeps a path for
    // "mark this FAILED by hand" without opening one for "mark this AVAILABLE".
    const requested = String(body.status ?? "").trim();
    if (!isCapabilityStatus(requested)) {
      return NextResponse.json(
        { success: false, message: "Unknown status.", data: null, meta: {}, errors: ["status_invalid"] },
        { status: 422 },
      );
    }
    if (requested === "AVAILABLE") {
      return NextResponse.json(
        {
          success: false,
          message:
            "AVAILABLE cannot be set directly. Record a test result and the status is derived from it.",
          data: null,
          meta: {},
          errors: ["use_record_test"],
        },
        { status: 409 },
      );
    }
    data.status = requested;
    data.statusNote = String(body.statusNote ?? capability.statusNote ?? "").trim() || null;
    handled = true;
  }

  if (!handled || Object.keys(data).length === 0) {
    return NextResponse.json(
      { success: false, message: "Nothing to record.", data: null, meta: {}, errors: ["no_fields"] },
      { status: 422 },
    );
  }

  try {
    const updated = await db.gridCapability.update({ where: { key }, data });

    await writeGridAudit({
      action: "grid.capability.updated",
      resource: "grid_capability",
      resourceId: updated.id,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      meta: {
        key,
        from: capability.status,
        to: updated.status,
        fields: Object.keys(data),
      },
    });

    logger.info("grid.capability.updated", { key, from: capability.status, to: updated.status, by: auth.session.email });

    return NextResponse.json({
      success: true,
      message: `Capability recorded as ${updated.status}.`,
      data: { key, status: updated.status, lastTestPassed: updated.lastTestPassed },
      meta: {},
      errors: [],
    });
  } catch (error) {
    logger.error("grid.capability.update_failed", { key, error: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json(
      { success: false, message: "The capability could not be updated.", data: null, meta: {}, errors: ["persistence_failed"] },
      { status: 500 },
    );
  }
}
