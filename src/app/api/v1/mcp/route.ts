import { NextRequest, NextResponse } from "next/server";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import {
  MCP_PROTOCOL_VERSION,
  authenticateMcpBearer,
  handleMcpJsonRpcRequest,
} from "@/lib/personal-intelligence/mcp-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/v1/mcp
 * Authenticated Model Context Protocol (MCP) JSON-RPC 2.0 Streamable HTTP endpoint.
 * Authenticates via Bearer `mcp_live_<token>` (exempt from cookie CSRF because it uses
 * explicit non-cookie Bearer authorization), enforces per-client scopes, owner isolation,
 * rate limits, and Emergency Execution Stop.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMcpBearer(req.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32000, message: auth.message, data: { code: auth.code } },
      },
      {
        status: auth.status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  let body: unknown;
  try {
    body = await readBoundedJsonOrThrow(req, 128 * 1024);
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid or oversized JSON payload." },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rpcRes = await handleMcpJsonRpcRequest(auth.client, body);
  return NextResponse.json(rpcRes.body, {
    status: rpcRes.status,
    headers: {
      "Cache-Control": "no-store",
      "X-MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
    },
  });
}

export async function GET() {
  return NextResponse.json(
    {
      service: "alaminn-personal-intelligence-mcp",
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: "json-rpc-http-post",
      authentication: "Bearer mcp_live_<token>",
      note: "Issue scoped per-device MCP credentials in /admin/alamin-ai.",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
