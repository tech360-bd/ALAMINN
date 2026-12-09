import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  MCP_SCOPES,
  MCP_TOOL_CATALOG,
  issueMcpCredential,
  listMcpCredentials,
  revokeMcpCredential,
} from "@/lib/personal-intelligence/mcp-server";

export const dynamic = "force-dynamic";

const IssueSchema = z.object({
  name: z.string().trim().min(2).max(120),
  clientType: z.enum(["laptop", "mobile", "coding_agent", "web_connector"]).default("laptop"),
  scopes: z.array(z.enum(MCP_SCOPES)).min(1).max(MCP_SCOPES.length),
  allowedProjectIds: z.array(z.string().max(191)).max(50).optional(),
  rateLimitPerMin: z.number().int().min(5).max(300).optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) return guard.response;

  const credentials = await listMcpCredentials(guard.session.userId);
  return ok({
    credentials,
    availableScopes: MCP_SCOPES,
    toolCatalog: MCP_TOOL_CATALOG.map((t) => ({
      name: t.name,
      description: t.description,
      requiredScope: t.requiredScope,
      isWrite: t.isWrite,
    })),
  });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.update");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-mcp-issue:${guard.session.userId}`, 15, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson(req);
  const parsed = IssueSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid MCP credential payload.",
      ["invalid_mcp_credential"],
      400
    );
  }

  const issued = await issueMcpCredential({
    userId: guard.session.userId,
    ...parsed.data,
  });

  await writeAudit(
    guard.session,
    "mcp.credential.issue",
    "McpClientCredential",
    issued.credential.id,
    {
      name: issued.credential.name,
      clientType: issued.credential.clientType,
      scopes: issued.credential.scopes,
    }
  );

  return ok(
    issued,
    "MCP credential issued. Copy the raw token now — it is displayed only once.",
    {},
    201
  );
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.update");
  if (guard.denied) return guard.response;

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) return fail("Missing `id` query parameter.", ["missing_id"], 400);

  const revoked = await revokeMcpCredential({
    userId: guard.session.userId,
    credentialId: id,
  });
  if (!revoked) return fail("MCP credential not found.", ["not_found"], 404);

  await writeAudit(guard.session, "mcp.credential.revoke", "McpClientCredential", id);
  return ok({ revoked: true }, "MCP credential revoked immediately.");
}
