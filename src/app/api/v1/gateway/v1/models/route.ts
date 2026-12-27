import { NextResponse, type NextRequest } from "next/server";
import { verifyEcosystemRequest, logEcosystemUsage } from "@/lib/ecosystem/gateway";
import { resolveAllProviderConfigs, getConfiguredRouterProviderIds } from "@/lib/ai/free-providers";
import { buildModelList, gatewayErrorBody } from "@/lib/api-platform/openai-gateway";
import type { ApiKeyScope } from "@/lib/api-platform/keys";

export const dynamic = "force-dynamic";

const ROUTE = "/api/v1/gateway/v1/models";

/**
 * GET /api/v1/gateway/v1/models — OpenAI-compatible model discovery.
 * Auth: `Authorization: Bearer <ALAMINN API key>` (scope: chat:invoke).
 * Lists only providers that are enabled and configured on the server; never
 * returns provider keys or base URLs.
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  const guard = await verifyEcosystemRequest(req, "", { scope: "chat:invoke" as ApiKeyScope, route: ROUTE });
  if (!guard.allowed) return guard.response;

  const { providers } = await resolveAllProviderConfigs();
  const body = buildModelList(getConfiguredRouterProviderIds(providers));
  await logEcosystemUsage(guard.credential ?? null, ROUTE, "GET", 200, Date.now() - started);
  return NextResponse.json(body, { status: 200, headers: { "cache-control": "no-store" } });
}

export async function POST() {
  return NextResponse.json(gatewayErrorBody({ status: 405, code: "invalid_request", message: "Use GET for model discovery." }), { status: 405 });
}
