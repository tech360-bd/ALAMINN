import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  exportPersonalIntelligenceBundle,
  purgePersonalIntelligenceData,
} from "@/lib/personal-intelligence/privacy-governance";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/alamin-ai/privacy — Export complete owner-scoped Personal Intelligence JSON bundle */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-export:${guard.session.userId}`, 10, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const bundle = await exportPersonalIntelligenceBundle(guard.session.userId);
  await writeAudit(
    guard.session,
    "personal_intelligence.export",
    "PersonalIntelligenceCore",
    guard.session.userId,
    bundle.counts
  );

  return ok({ bundle }, "Personal Intelligence archive exported.");
}

/** POST /api/v1/admin/alamin-ai/privacy — Policy-compliant deletion of Personal Intelligence records */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;

  const raw = await readJson<{ confirmPhrase?: string }>(req);
  if (!raw?.confirmPhrase) {
    return fail("Confirmation phrase is required.", ["confirmation_required"], 400);
  }

  try {
    const result = await purgePersonalIntelligenceData({
      userId: guard.session.userId,
      confirmPhrase: raw.confirmPhrase,
    });
    await writeAudit(
      guard.session,
      "personal_intelligence.purge",
      "PersonalIntelligenceCore",
      guard.session.userId,
      result
    );
    return ok({ result }, "Personal Intelligence records purged per policy.");
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Purge failed.", ["invalid_confirmation"], 400);
  }
}
