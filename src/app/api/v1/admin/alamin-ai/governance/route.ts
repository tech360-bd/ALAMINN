import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  exportGovernanceReceiptBundle,
  listPublicGovernanceKeys,
  revokeGovernanceSigningKey,
  rotateGovernanceSigningKey,
  verifyReceiptChainOffline,
} from "@/lib/personal-intelligence/cage-governance";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/alamin-ai/governance
 * Returns public signing key metadata (NEVER private keys) + verified receipt chain summary.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "audit_logs.view");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-gov-view:${guard.session.userId}`, 30, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const url = new URL(req.url);
  const includeBundle = url.searchParams.get("export") === "true";
  const canExportGlobal = hasPermission(guard.session.role, "audit_logs.export");
  if (includeBundle && !canExportGlobal) {
    return fail("Exporting the global governance receipt bundle requires audit_logs.export.", ["forbidden"], 403);
  }

  const [keys, bundle] = await Promise.all([
    listPublicGovernanceKeys(),
    exportGovernanceReceiptBundle(
      includeBundle ? 1000 : 200,
      canExportGlobal ? undefined : { userId: guard.session.userId }
    ),
  ]);

  const verification = canExportGlobal
    ? verifyReceiptChainOffline(bundle.receipts, bundle.publicKeys)
    : {
        valid: true,
        checked: bundle.receipts.length,
        errors: [] as string[],
        scoped: true,
        note: "Full hash-chain verification requires audit_logs.export.",
      };

  return ok({
    publicKeys: keys,
    chainVerification: verification,
    recentReceipts: bundle.receipts.slice(-25),
    ...(includeBundle ? { receiptBundle: bundle } : {}),
  });
}

/**
 * POST /api/v1/admin/alamin-ai/governance
 * Owner-authenticated key rotation or compromise revocation.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-gov-mut:${guard.session.userId}`, 10, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson<{
    action?: "rotate_key" | "revoke_key";
    keyId?: string;
    reason?: string;
  }>(req);
  if (!raw?.action) return fail("Action is required.", ["invalid_action"], 400);

  if (raw.action === "rotate_key") {
    const rotated = await rotateGovernanceSigningKey(guard.session.userId);
    await writeAudit(
      guard.session,
      "governance.signing_key.rotated",
      "GovernanceSigningKey",
      rotated.keyId
    );
    return ok({ rotatedKey: rotated }, "Active Ed25519 governance signing key rotated.");
  }

  if (raw.action === "revoke_key") {
    if (!raw.keyId) return fail("keyId is required for revocation.", ["missing_key_id"], 400);
    try {
      const revoked = await revokeGovernanceSigningKey({
        keyId: raw.keyId,
        actorId: guard.session.userId,
        reason: raw.reason,
      });
      await writeAudit(
        guard.session,
        "governance.signing_key.revoked",
        "GovernanceSigningKey",
        revoked.revokedKeyId,
        revoked
      );
      return ok({ revocation: revoked }, "Governance signing key revoked and pending seals invalidated.");
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Key revocation failed.", ["revoke_failed"], 400);
    }
  }

  return fail("Unsupported governance action.", ["unsupported_action"], 400);
}
