import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  audit: vi.fn(),
  evaluate: vi.fn(),
  consume: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    project: { count: mocks.count, findMany: mocks.findMany },
    auditLog: { create: mocks.audit },
  },
}));
vi.mock("@/lib/personal-intelligence/cage-governance", () => ({
  evaluateAndMintExecutionSeal: mocks.evaluate,
  consumeSingleUseExecutionSeal: mocks.consume,
}));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({
  isEmergencyStopActive: mocks.stop,
}));

import {
  handleMcpJsonRpcRequest,
  type AuthenticatedMcpClient,
} from "@/lib/personal-intelligence/mcp-server";

function client(allowedProjectIds: string[] | null, id = "credential-business-context"): AuthenticatedMcpClient {
  return {
    id,
    userId: "owner-1",
    name: "Business context test",
    clientType: "web_connector",
    scopes: ["projects:read"],
    allowedProjectIds,
    rateLimitPerMin: 60,
  };
}

async function callBusinessContext(authenticated: AuthenticatedMcpClient) {
  const response = await handleMcpJsonRpcRequest(authenticated, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_business_context", arguments: {} },
  });
  expect(response.status).toBe(200);
  const body = response.body as {
    result: { content: Array<{ text: string }>; isError: boolean };
  };
  expect(body.result.isError).toBe(false);
  return JSON.parse(body.result.content[0].text) as Record<string, unknown>;
}

describe("MCP business context exposure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.stop.mockResolvedValue({ halted: false });
    mocks.evaluate.mockResolvedValue({
      decision: "ALLOW",
      seal: { sealId: "seal-1" },
      receipt: { id: "receipt-1" },
    });
    mocks.consume.mockResolvedValue(undefined);
    mocks.audit.mockResolvedValue({});
  });

  it("returns only non-PII counts and applies the canonical public-project filter", async () => {
    mocks.count.mockResolvedValue(1);
    const output = await callBusinessContext(client(["project-public", "project-private"]));

    expect(output).toEqual({ canonicalAgent: "alaminn-agent", projectCount: 1 });
    expect(mocks.count).toHaveBeenCalledWith({
      where: {
        id: { in: ["project-public", "project-private"] },
        ...PUBLIC_PROJECT_WHERE,
      },
    });
  });

  it("does not turn an omitted project grant into an unbounded count", async () => {
    const output = await callBusinessContext(client(null, "credential-no-projects"));
    expect(output).toEqual({ canonicalAgent: "alaminn-agent", projectCount: 0 });
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it("uses the same public and confidentiality boundary for project search", async () => {
    mocks.findMany.mockResolvedValue([]);
    const response = await handleMcpJsonRpcRequest(client(["project-public"], "credential-search"), {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "search_projects", arguments: {} },
    });
    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: { in: ["project-public"] },
        ...PUBLIC_PROJECT_WHERE,
      }),
    }));
  });
});
