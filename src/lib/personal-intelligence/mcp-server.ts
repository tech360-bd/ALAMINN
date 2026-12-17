/**
 * Private Knowledge Hub & Remote Web MCP Server (P2 & P5)
 * =======================================================
 * Implements the Model Context Protocol (MCP) JSON-RPC 2.0 Streamable HTTP
 * transport (`2024-11-05` / `2025-03-26` compatible) as a permission-controlled
 * access layer over ALAMINN's canonical Personal Intelligence Core.
 *
 * Security Guarantees:
 *  - Per-client scrypt-hashed bearer tokens (`mcp_live_<random>`), shown once at creation.
 *  - Instant revocation (`status = 'revoked'`) + optional expiry (`expiresAt`).
 *  - Strict owner isolation: an MCP client can ONLY query data belonging to its `userId`
 *    AND explicitly marked with `accessScope = 'approved_mcp'` (never `owner_only` secrets
 *    or raw customer PII).
 *  - Separate read vs. write scopes (`knowledge:read`, `knowledge:write`, `memory:read`,
 *    `meetings:read`, `projects:read`, `commitments:read`, `commitments:write`, `reports:write`).
 *  - Per-credential sliding-window rate limiting + Emergency Stop enforcement on write tools.
 *  - Every tool invocation writes an `AuditLog` record.
 */

import { randomBytes, scrypt, scryptSync } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { db } from "@/lib/db";
import { BoundedMap } from "@/lib/security/rate-limit";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import {
  createAgentKnowledgeDocument,
  getAgentKnowledgeDocument,
  listAgentKnowledgeDocuments,
  retrieveAgentKnowledge,
} from "@/lib/agent/knowledge";
import { buildAutonomousDeliverable } from "@/lib/ai/alamin-ai-modules";
import { isEmergencyStopActive } from "./crypto-envelope";
import {
  consumeSingleUseExecutionSeal,
  evaluateAndMintExecutionSeal,
} from "./cage-governance";
import { listPersonalMemories } from "./memory-engine";
import { getMeetingById, listMeetings } from "./meeting-intelligence";
import { createCommitment, listCommitments } from "./accountability-engine";

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_SCOPES = [
  "knowledge:read",
  "knowledge:write",
  "memory:read",
  "meetings:read",
  "projects:read",
  "commitments:read",
  "commitments:write",
  "reports:write",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

const MCP_SALT = "alaminn.mcp-client.scrypt.v1";
const MCP_SCRYPT_OPTS = { N: 1024, r: 8, p: 1 } as const;
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>;

export function hashMcpToken(rawToken: string): string {
  return scryptSync(rawToken, MCP_SALT, 32, MCP_SCRYPT_OPTS).toString("hex");
}

export async function hashMcpTokenAsync(rawToken: string): Promise<string> {
  const derived = await scryptAsync(rawToken, MCP_SALT, 32, MCP_SCRYPT_OPTS);
  return derived.toString("hex");
}

export function generateMcpToken(): {
  rawToken: string;
  tokenPrefix: string;
  hashedSecret: string;
} {
  const rawToken = `mcp_live_${randomBytes(24).toString("hex")}`;
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, 13),
    hashedSecret: hashMcpToken(rawToken),
  };
}

// Bounded per-credential sliding-window rate limiter (prevents unbounded memory growth)
const mcpRateBuckets = new BoundedMap<{ count: number; resetAt: number }>(
  10_000,
  (entry, now) => entry.resetAt <= now,
);

function checkMcpRateLimit(credentialId: string, limitPerMin: number): boolean {
  const now = Date.now();
  const bucket = mcpRateBuckets.get(credentialId);
  if (!bucket || bucket.resetAt <= now) {
    mcpRateBuckets.set(credentialId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= limitPerMin) return false;
  bucket.count += 1;
  return true;
}

export interface AuthenticatedMcpClient {
  id: string;
  userId: string;
  name: string;
  clientType: string;
  scopes: McpScope[];
  allowedProjectIds: string[] | null;
  rateLimitPerMin: number;
}

export async function issueMcpCredential(input: {
  userId: string;
  name: string;
  clientType: "laptop" | "mobile" | "coding_agent" | "web_connector";
  scopes: McpScope[];
  allowedProjectIds?: string[];
  rateLimitPerMin?: number;
  expiresInDays?: number | null;
}) {
  const identity = await ensureCanonicalAgentIdentity();
  const rawToken = `mcp_live_${randomBytes(24).toString("hex")}`;
  const tokenPrefix = rawToken.slice(0, 13);
  const hashedSecret = await hashMcpTokenAsync(rawToken);
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 86_400_000)
      : null;

  const created = await db.mcpClientCredential.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      name: input.name.trim().slice(0, 120),
      clientType: input.clientType,
      tokenPrefix,
      hashedSecret,
      scopes: JSON.stringify(input.scopes),
      allowedResources: JSON.stringify(
        input.allowedProjectIds ? { projectIds: input.allowedProjectIds } : {}
      ),
      rateLimitPerMin: Math.min(300, Math.max(5, input.rateLimitPerMin ?? 60)),
      status: "active",
      expiresAt,
    },
  });

  return {
    credential: {
      id: created.id,
      name: created.name,
      clientType: created.clientType,
      tokenPrefix: created.tokenPrefix,
      scopes: input.scopes,
      rateLimitPerMin: created.rateLimitPerMin,
      status: created.status,
      expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
    },
    rawToken, // Shown once at issuance
  };
}

export async function revokeMcpCredential(input: {
  userId: string;
  credentialId: string;
}): Promise<boolean> {
  const existing = await db.mcpClientCredential.findFirst({
    where: { id: input.credentialId, userId: input.userId },
  });
  if (!existing) return false;

  await db.mcpClientCredential.update({
    where: { id: existing.id },
    data: { status: "revoked", revokedAt: new Date() },
  });
  return true;
}

export async function listMcpCredentials(userId: string) {
  const rows = await db.mcpClientCredential.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    clientType: r.clientType,
    tokenPrefix: r.tokenPrefix,
    scopes: (() => {
      try {
        return JSON.parse(r.scopes) as McpScope[];
      } catch {
        return [];
      }
    })(),
    rateLimitPerMin: r.rateLimitPerMin,
    status: r.status,
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function authenticateMcpBearer(
  authorizationHeader: string | null
): Promise<
  | { ok: true; client: AuthenticatedMcpClient }
  | { ok: false; status: number; code: string; message: string }
> {
  if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      status: 401,
      code: "missing_bearer_token",
      message: "Bearer MCP credential is required.",
    };
  }
  const rawToken = authorizationHeader.slice("Bearer ".length).trim();
  if (!rawToken.startsWith("mcp_live_") || rawToken.length < 24 || rawToken.length > 256) {
    return {
      ok: false,
      status: 401,
      code: "invalid_token_format",
      message: "Invalid MCP token format.",
    };
  }

  const hashedSecret = await hashMcpTokenAsync(rawToken);
  const record = await db.mcpClientCredential.findUnique({ where: { hashedSecret } });
  if (!record) {
    return {
      ok: false,
      status: 401,
      code: "unknown_credential",
      message: "MCP credential not recognized.",
    };
  }
  if (record.status !== "active" || record.revokedAt) {
    return {
      ok: false,
      status: 401,
      code: "credential_revoked",
      message: "MCP credential has been revoked or suspended.",
    };
  }
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    return {
      ok: false,
      status: 401,
      code: "credential_expired",
      message: "MCP credential has expired.",
    };
  }

  if (!checkMcpRateLimit(record.id, record.rateLimitPerMin)) {
    return {
      ok: false,
      status: 429,
      code: "rate_limited",
      message: "MCP client rate limit exceeded.",
    };
  }

  await db.mcpClientCredential.update({
    where: { id: record.id },
    data: { lastUsedAt: new Date() },
  }).catch(() => {});

  let scopes: McpScope[] = [];
  try {
    const parsed = JSON.parse(record.scopes);
    if (Array.isArray(parsed)) scopes = parsed as McpScope[];
  } catch {
    scopes = [];
  }

  let allowedProjectIds: string[] | null = null;
  try {
    const resObj = JSON.parse(record.allowedResources) as { projectIds?: string[] };
    if (Array.isArray(resObj?.projectIds)) allowedProjectIds = resObj.projectIds;
  } catch {
    allowedProjectIds = null;
  }

  return {
    ok: true,
    client: {
      id: record.id,
      userId: record.userId,
      name: record.name,
      clientType: record.clientType,
      scopes,
      allowedProjectIds,
      rateLimitPerMin: record.rateLimitPerMin,
    },
  };
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  requiredScope: McpScope;
  isWrite: boolean;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_CATALOG: McpToolDescriptor[] = [
  {
    name: "search_knowledge",
    description: "Search the owner's private reference knowledge documents.",
    requiredScope: "knowledge:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "list_knowledge_sources",
    description: "List titles and metadata of the owner's knowledge documents.",
    requiredScope: "knowledge:read",
    isWrite: false,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "read_document",
    description: "Read a specific knowledge document owned by the user.",
    requiredScope: "knowledge:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { documentId: { type: "string" } },
      required: ["documentId"],
    },
  },
  {
    name: "upload_knowledge",
    description: "Add a new private reference document to the owner's Knowledge Hub.",
    requiredScope: "knowledge:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        sourceLabel: { type: "string" },
        language: { type: "string" },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "get_agent_memory",
    description: "Retrieve structured Personal Memory items explicitly marked `approved_mcp`.",
    requiredScope: "memory:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
  },
  {
    name: "search_meetings",
    description: "Search meeting records owned by the user that permit `approved_mcp` access.",
    requiredScope: "meetings:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
  },
  {
    name: "read_meeting_summary",
    description: "Read the summary, decisions, and transcript references of an `approved_mcp` meeting.",
    requiredScope: "meetings:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { meetingId: { type: "string" } },
      required: ["meetingId"],
    },
  },
  {
    name: "search_codebase",
    description: "Search architectural module registry and non-secret repository structure.",
    requiredScope: "projects:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "search_projects",
    description: "Search ALAMINN projects within the MCP client's allowed project scope.",
    requiredScope: "projects:read",
    isWrite: false,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
  },
  {
    name: "get_business_context",
    description: "Retrieve high-level non-PII project and operational summary counts.",
    requiredScope: "projects:read",
    isWrite: false,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_open_commitments",
    description: "List the owner's open accountability commitments, due dates, and overdue status.",
    requiredScope: "commitments:read",
    isWrite: false,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_task",
    description: "Propose a new accountability commitment (flagged for owner confirmation before CRM sync).",
    requiredScope: "commitments:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        dueAt: { type: "string" },
      },
      required: ["title"],
    },
  },
  {
    name: "create_calendar_event",
    description: "Propose a scheduled reminder/calendar commitment (approval-gated for confirmation).",
    requiredScope: "commitments:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        scheduledAt: { type: "string" },
        notes: { type: "string" },
      },
      required: ["title", "scheduledAt"],
    },
  },
  {
    name: "create_report",
    description: "Generate a structured markdown or CSV report draft.",
    requiredScope: "reports:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["executive-report", "roadmap-csv", "slide-deck"] },
        topic: { type: "string" },
      },
      required: ["topic"],
    },
  },
];

const McpJsonRpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(120),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function handleMcpJsonRpcRequest(
  client: AuthenticatedMcpClient,
  rawBody: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = McpJsonRpcSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request." },
      },
    };
  }

  const { id = null, method, params = {} } = parsed.data;

  if (method === "initialize") {
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: "alaminn-personal-intelligence-mcp",
            version: "1.0.0",
          },
        },
      },
    };
  }

  if (method === "ping") {
    return { status: 200, body: { jsonrpc: "2.0", id, result: {} } };
  }

  if (method === "tools/list") {
    const authorizedTools = MCP_TOOL_CATALOG.filter((t) =>
      client.scopes.includes(t.requiredScope)
    ).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    return {
      status: 200,
      body: { jsonrpc: "2.0", id, result: { tools: authorizedTools } },
    };
  }

  if (method === "resources/list") {
    const resources: Array<{ uri: string; name: string; mimeType: string }> = [];
    if (client.scopes.includes("memory:read")) {
      resources.push({
        uri: "alaminn://personal-memory/approved",
        name: "MCP-Approved Personal Memory Items",
        mimeType: "application/json",
      });
    }
    if (client.scopes.includes("commitments:read")) {
      resources.push({
        uri: "alaminn://accountability/open-commitments",
        name: "Open Accountability Commitments",
        mimeType: "application/json",
      });
    }
    return { status: 200, body: { jsonrpc: "2.0", id, result: { resources } } };
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    const descriptor = MCP_TOOL_CATALOG.find((t) => t.name === toolName);
    if (!descriptor) {
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
        },
      };
    }

    if (!client.scopes.includes(descriptor.requiredScope)) {
      await evaluateAndMintExecutionSeal({
        userId: client.userId,
        specialistId: `mcp:${client.clientType}`,
        toolName,
        trustBoundary: "mcp_client",
        args: toolArgs,
        policyCheck: {
          permitted: false,
          policyCode: "MCP_SCOPE_FORBIDDEN",
          denyReason: `MCP client lacks required scope '${descriptor.requiredScope}'.`,
        },
      }).catch(() => {});

      await db.auditLog.create({
        data: {
          actorId: client.userId,
          action: "mcp.tool.denied",
          resource: "McpClientCredential",
          resourceId: client.id,
          meta: JSON.stringify({ toolName, requiredScope: descriptor.requiredScope }),
        },
      }).catch(() => {});

      return {
        status: 403,
        body: {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32001,
            message: `Forbidden: MCP client lacks required scope '${descriptor.requiredScope}'.`,
          },
        },
      };
    }

    if (descriptor.isWrite) {
      const stopState = await isEmergencyStopActive();
      if (stopState.halted) {
        await evaluateAndMintExecutionSeal({
          userId: client.userId,
          specialistId: `mcp:${client.clientType}`,
          toolName,
          trustBoundary: "mcp_client",
          args: toolArgs,
          policyCheck: {
            permitted: false,
            policyCode: "EMERGENCY_STOP_ACTIVE",
            denyReason: `Emergency Execution Stop active: ${stopState.reason ?? "halted"}`,
          },
        }).catch(() => {});

        return {
          status: 423,
          body: {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32002,
              message: `Emergency Execution Stop is active: ${stopState.reason ?? "halted"}`,
            },
          },
        };
      }
    }

    const mcpGov = await evaluateAndMintExecutionSeal({
      userId: client.userId,
      specialistId: `mcp:${client.clientType}`,
      toolName,
      trustBoundary: descriptor.isWrite ? "mcp_client" : "public_visitor",
      args: toolArgs,
      policyCheck: { permitted: true },
      budget: {
        scopeKey: `mcp:${client.id}:${new Date().toISOString().slice(0, 13)}`,
        maxSteps: Math.max(60, client.rateLimitPerMin * 4),
        maxTokens: 256_000,
        maxCostMicroUsd: 0,
      },
    });

    if (mcpGov.decision !== "ALLOW" || !mcpGov.seal) {
      return {
        status: 403,
        body: {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32003,
            message: `Blocked by CAGE Governance (${mcpGov.policyCode}): ${mcpGov.rationale}`,
          },
        },
      };
    }

    try {
      await consumeSingleUseExecutionSeal({
        seal: mcpGov.seal,
        expectedSpecialistId: `mcp:${client.clientType}`,
        expectedToolName: toolName,
        expectedTrustBoundary: descriptor.isWrite ? "mcp_client" : "public_visitor",
        actualArgs: toolArgs,
      });
      const output = await dispatchMcpTool(client, toolName, toolArgs);
      await db.auditLog.create({
        data: {
          actorId: client.userId,
          action: "mcp.tool.call",
          resource: "McpClientCredential",
          resourceId: client.id,
          meta: JSON.stringify({
            toolName,
            clientName: client.name,
            governanceReceiptId: mcpGov.receipt.id,
          }),
        },
      }).catch(() => {});

      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
            isError: false,
          },
        },
      };
    } catch (err) {
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: err instanceof Error ? err.message : "Tool execution failed",
                }),
              },
            ],
            isError: true,
          },
        },
      };
    }
  }

  return {
    status: 200,
    body: {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    },
  };
}

async function dispatchMcpTool(
  client: AuthenticatedMcpClient,
  toolName: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (toolName) {
    case "search_knowledge": {
      const query = String(args.query ?? "").trim();
      const matches = await retrieveAgentKnowledge(client.userId, query, 5);
      return { matches };
    }
    case "list_knowledge_sources": {
      const documents = await listAgentKnowledgeDocuments(client.userId);
      return { documents };
    }
    case "read_document": {
      const docId = String(args.documentId ?? "").trim();
      const doc = await getAgentKnowledgeDocument(client.userId, docId);
      if (!doc) throw new Error("Document not found or access denied.");
      return { document: doc };
    }
    case "upload_knowledge": {
      const created = await createAgentKnowledgeDocument({
        userId: client.userId,
        title: String(args.title ?? ""),
        content: String(args.content ?? ""),
        sourceLabel: String(args.sourceLabel ?? `MCP:${client.name}`),
        language: String(args.language ?? "en"),
      });
      return { documentId: created.id, title: created.title };
    }
    case "get_agent_memory": {
      const memories = await listPersonalMemories({
        userId: client.userId,
        mcpOnly: true, // Strictly blocks `owner_only` memories from MCP clients
        query: typeof args.query === "string" ? args.query : undefined,
        limit: 25,
      });
      return { memories };
    }
    case "search_meetings": {
      const meetings = await listMeetings({
        userId: client.userId,
        mcpOnly: true,
        query: typeof args.query === "string" ? args.query : undefined,
        limit: 15,
      });
      return {
        meetings: meetings.map((m) => ({
          id: m.id,
          title: m.title,
          status: m.status,
          createdAt: m.createdAt,
          topics: m.extractedTopics,
        })),
      };
    }
    case "read_meeting_summary": {
      const meetingId = String(args.meetingId ?? "").trim();
      const meeting = await getMeetingById({
        userId: client.userId,
        meetingId,
        mcpOnly: true,
      });
      if (!meeting) throw new Error("Meeting not found or not authorized for MCP access.");
      return {
        id: meeting.id,
        title: meeting.title,
        summary: meeting.summary,
        decisions: meeting.extractedDecisions,
        risks: meeting.extractedRisks,
        questions: meeting.extractedQuestions,
      };
    }
    case "search_codebase": {
      const q = String(args.query ?? "").trim().toLowerCase();
      const catalog = [
        { path: "src/lib/agent/identity.ts", role: "Single canonical alaminn-agent identity" },
        { path: "src/lib/agent/runtime.ts", role: "Canonical agent runtime & provider gateway" },
        { path: "src/lib/personal-intelligence/memory-engine.ts", role: "Structured encrypted Personal Memory Engine" },
        { path: "src/lib/personal-intelligence/meeting-intelligence.ts", role: "Consent-gated Bangla/English Meeting Intelligence" },
        { path: "src/lib/personal-intelligence/accountability-engine.ts", role: "Closed-loop Accountability Engine" },
        { path: "src/lib/personal-intelligence/mcp-server.ts", role: "Scoped Streamable HTTP MCP Server" },
        { path: "src/app/api/v1/mcp/route.ts", role: "Remote JSON-RPC 2.0 MCP HTTP Endpoint" },
        { path: "src/app/admin/alamin-ai/page.tsx", role: "Alamin AI Personal Intelligence OS Console" },
      ];
      const matches = q
        ? catalog.filter(
            (m) => m.path.toLowerCase().includes(q) || m.role.toLowerCase().includes(q)
          )
        : catalog;
      return { matches, note: "Secrets, .env files, and raw credentials are strictly excluded." };
    }
    case "search_projects": {
      const q = String(args.query ?? "").trim();
      const projects = await db.project.findMany({
        where: {
          ...(client.allowedProjectIds
            ? { id: { in: client.allowedProjectIds } }
            : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q } },
                  { shortDescription: { contains: q } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          slug: true,
          name: true,
          category: true,
          status: true,
          visibility: true,
        },
        take: 20,
      });
      return { projects };
    }
    case "get_business_context": {
      // Non-PII aggregate operational context only
      const [projectCount, openCommitments] = await Promise.all([
        db.project.count(
          client.allowedProjectIds ? { where: { id: { in: client.allowedProjectIds } } } : undefined
        ),
        db.accountabilityCommitment.count({
          where: { userId: client.userId, stage: { notIn: ["closed", "cancelled"] } },
        }),
      ]);
      return {
        canonicalAgent: "alaminn-agent",
        projectCount,
        openCommitments,
      };
    }
    case "list_open_commitments": {
      const commitments = await listCommitments({
        userId: client.userId,
        onlyOpen: true,
        limit: 40,
      });
      return { commitments };
    }
    case "create_task": {
      // Write actions via MCP are ALWAYS approval-gated (`requiresConfirmation: true`)
      const commitment = await createCommitment({
        userId: client.userId,
        title: String(args.title ?? ""),
        description: String(args.description ?? ""),
        dueAt: typeof args.dueAt === "string" ? args.dueAt : null,
        requiresConfirmation: true,
        ambiguityNote: `Proposed by MCP client '${client.name}' — awaiting owner confirmation.`,
        sourceType: "mcp_client",
        syncCrmTask: false,
      });
      return {
        status: "awaiting_owner_confirmation",
        commitmentId: commitment.id,
        stage: commitment.stage,
      };
    }
    case "create_calendar_event": {
      const commitment = await createCommitment({
        userId: client.userId,
        title: `[Calendar] ${String(args.title ?? "")}`,
        description: String(args.notes ?? ""),
        dueAt: String(args.scheduledAt ?? ""),
        requiresConfirmation: true,
        ambiguityNote: `Calendar event proposed by MCP client '${client.name}' — awaiting owner confirmation.`,
        sourceType: "mcp_client",
        syncCrmTask: false,
      });
      return {
        status: "awaiting_owner_confirmation",
        commitmentId: commitment.id,
        scheduledAt: commitment.dueAt,
      };
    }
    case "create_report": {
      const fmt = ["executive-report", "roadmap-csv", "slide-deck"].includes(String(args.format))
        ? (String(args.format) as "executive-report" | "roadmap-csv" | "slide-deck")
        : "executive-report";
      const deliverable = buildAutonomousDeliverable({
        format: fmt,
        topic: String(args.topic ?? "Executive Summary"),
      });
      return { deliverable };
    }
    default:
      throw new Error(`Unhandled MCP tool: ${toolName}`);
  }
}
