import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fail, ok, readJson, writeAudit } from "@/lib/admin-api-server";
import { getMetaOAuthAccessToken } from "@/lib/integrations/oauth-server";
import { connectSelectedMetaResources, discoverMetaResources } from "@/lib/social/meta-setup";
import { recordMetaDiscoveryEvidence, recordMetaSelectionEvidence } from "@/lib/integrations/meta-setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "social.accounts.manage");
  if (guard.denied) return guard.response;
  try {
    const { token } = await getMetaOAuthAccessToken();
    const resources = await discoverMetaResources(token);
    await recordMetaDiscoveryEvidence(resources.length, resources[0]?.permissions ?? []);
    await writeAudit(guard.session, "social_meta_resources_discovered", "SocialAccount", "meta", { count: resources.length });
    return ok({ resources });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Meta resource discovery failed.";
    await writeAudit(guard.session, "social_meta_resource_discovery_failed", "SocialAccount", "meta", {});
    return fail(message, ["meta_discovery_failed"], 400);
  }
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "social.accounts.manage");
  if (guard.denied) return guard.response;
  const body = await readJson<{ resources?: Array<{ platform?: string; externalId?: string; replaceConnected?: boolean }> }>(req);
  if (!body || !Array.isArray(body.resources) || body.resources.length < 1 || body.resources.length > 100) return fail("Select between one and 100 Meta resources.", ["invalid_selection"], 400);
  try {
    const { token, expiresAt } = await getMetaOAuthAccessToken();
    const selection = body.resources.map((resource) => ({ platform: resource.platform ?? "", externalId: resource.externalId ?? "", replaceConnected: resource.replaceConnected === true }));
    const connected = await connectSelectedMetaResources(token, expiresAt, selection);
    const connectedCount = connected.filter((item) => item.connected).length;
    const failedCount = connected.length - connectedCount;
    await recordMetaSelectionEvidence(connectedCount, failedCount);
    await writeAudit(guard.session, "social_meta_resources_connected", "SocialAccount", "meta", { connected: connectedCount, failed: failedCount, platforms: [...new Set(connected.filter((item) => item.connected).map((item) => item.platform))] });
    return ok({ resources: connected }, failedCount ? `${connectedCount} connected; ${failedCount} failed. Review each result and retry after correcting setup.` : "Selected resources are connected with publishing left approval-gated.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Selected Meta resources could not be connected.";
    await writeAudit(guard.session, "social_meta_resource_connect_failed", "SocialAccount", "meta", {});
    return fail(message, ["meta_connect_failed"], 400);
  }
}
