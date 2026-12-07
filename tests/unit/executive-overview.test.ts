import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Executive Overview aggregation: permission gating, honest empty and
 * not-configured states, attention ordering, and the rule that a counter
 * which cannot be read is null rather than zero.
 */

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

// Everything the mock factories close over must be created inside vi.hoisted,
// because vi.mock is hoisted above the module body.
const state = vi.hoisted(() => {
  const rows: Record<string, Row[]> = {};
  const failing = new Set<string>();
  const reads: Record<string, number> = {};

  const matches = (row: Row, where: Where = {}): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return (condition as Where[]).some((w) => matches(row, w));
      const value = row[key];
      if (condition === null) return value === null || value === undefined;
      if (condition instanceof Date) {
        return value instanceof Date && value.getTime() === condition.getTime();
      }
      if (typeof condition === "object") {
        const c = condition as Record<string, unknown>;
        const time = (v: unknown) => new Date(v as string | number | Date).getTime();
        if ("in" in c) return (c.in as unknown[]).includes(value);
        if ("notIn" in c) return !(c.notIn as unknown[]).includes(value);
        if ("not" in c) return value !== c.not;
        if ("gte" in c) return value != null && time(value) >= time(c.gte);
        if ("lte" in c) return value != null && time(value) <= time(c.lte);
        if ("gt" in c) return value != null && time(value) > time(c.gt);
        if ("lt" in c) return value != null && time(value) < time(c.lt);
        throw new Error(`unsupported condition ${JSON.stringify(c)}`);
      }
      return value === condition;
    });

  const delegate = (model: string) => {
    const read = (where?: Where) => {
      reads[model] = (reads[model] ?? 0) + 1;
      if (failing.has(model)) throw new Error(`${model} unavailable`);
      return (rows[model] ?? []).filter((row) => matches(row, where));
    };
    return {
      count: async ({ where }: { where?: Where } = {}) => read(where).length,
      findMany: async ({
        where,
        orderBy,
        take,
        select,
      }: {
        where?: Where;
        orderBy?: Record<string, "asc" | "desc">;
        take?: number;
        select?: Record<string, true>;
      } = {}) => {
        let out = read(where);
        if (orderBy) {
          const [field, dir] = Object.entries(orderBy)[0];
          out = [...out].sort((a, b) => {
            const av = new Date(a[field] as string).getTime();
            const bv = new Date(b[field] as string).getTime();
            return dir === "desc" ? bv - av : av - bv;
          });
        }
        if (typeof take === "number") out = out.slice(0, take);
        if (select) {
          out = out.map((row) =>
            Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]))
          );
        }
        return out;
      },
      findUnique: async ({ where }: { where: Where }) => read(where)[0] ?? null,
      aggregate: async ({ where, _sum }: { where?: Where; _sum: Record<string, true> }) => {
        const sums: Record<string, number | null> = {};
        for (const field of Object.keys(_sum)) {
          const values = read(where).map((row) => row[field]);
          sums[field] = values.length
            ? values.reduce<number>((a, b) => a + Number(b ?? 0), 0)
            : null;
        }
        return { _sum: sums };
      },
      groupBy: async ({
        by,
        where,
        _sum,
      }: {
        by: string[];
        where?: Where;
        _sum: Record<string, true>;
      }) => {
        const groups = new Map<string, Row[]>();
        for (const row of read(where)) {
          const key = by.map((f) => String(row[f])).join(" ");
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.entries()].map(([key, groupRows]) => {
          const out: Row = {};
          by.forEach((f, i) => (out[f] = key.split(" ")[i]));
          out._sum = Object.fromEntries(
            Object.keys(_sum).map((f) => [
              f,
              groupRows.reduce<number>((a, b) => a + Number(b[f] ?? 0), 0),
            ])
          );
          return out;
        });
      },
    };
  };

  const models = [
    "agentIdentity", "aiTask", "aiChatConversation", "agentExecution", "inboxConversation",
    "socialConversation", "supportConversation", "websiteComment", "socialAccount",
    "socialApproval", "socialContent", "socialContentTarget", "socialAutomationState",
    "outboundEmailJob", "emailCampaign", "newsletterSubscriber", "contact", "inquiry",
    "opportunity", "meetingRequest", "article", "cmsEntry", "caseStudy", "mediaAsset",
    "socialCampaign", "seoAudit", "aeoCheckRun", "automationRule", "automationSequence",
    "automationRunLog", "project", "task", "analyticsEvent", "aiApproval", "serviceReview",
    "user", "systemHealth", "auditLog", "notification",
  ];

  return {
    rows,
    failing,
    reads,
    delegate,
    models,
    connectionReads: 0,
    connections: [] as {
      id: string;
      enabled: boolean;
      configured: boolean;
      lastTestOk: boolean | null;
    }[],
    emailProviders: [] as { id: string; enabled: boolean; configured: boolean }[],
    smsProviders: [] as { id: string; enabled: boolean; configured: boolean }[],
  };
});

vi.mock("@/lib/db", () => ({
  db: Object.fromEntries(state.models.map((m) => [m, state.delegate(m)])),
}));

vi.mock("@/lib/email/providers", () => ({
  resolveAllEmailProviderConfigs: async () => ({
    providers: state.emailProviders.map((p) => ({
      spec: { id: p.id },
      enabled: p.enabled,
      configured: p.configured,
    })),
    global: { preferredProvider: "auto", fallbackOrder: [] },
  }),
}));

vi.mock("@/lib/sms/providers", () => ({
  resolveAllSmsProviderConfigs: async () => ({
    providers: state.smsProviders.map((p) => ({
      spec: { id: p.id },
      enabled: p.enabled,
      configured: p.configured,
    })),
    global: { preferredProvider: "auto", fallbackOrder: [], devModeAlwaysLog: true },
  }),
}));

vi.mock("@/lib/integrations/store", () => ({
  readConnectionPublic: async (def: { id: string }) => {
    state.connectionReads += 1;
    const row = state.connections.find((c) => c.id === def.id);
    return {
      id: def.id,
      enabled: row?.enabled ?? false,
      values: {},
      configured: row?.configured ?? false,
      lastTestAt: null,
      lastTestOk: row?.lastTestOk ?? null,
      lastTestMessage: null,
    };
  },
}));

vi.mock("@/lib/env", () => ({
  env: () => ({
    whatsappApiConfigured: false,
    backupStatusFile: null,
    backupMaxAgeHours: 30,
  }),
}));

import { getExecutiveOverview, getWorkspaceOverview } from "@/lib/command-center/overview";
import { INTEGRATIONS, isConnectable } from "@/lib/integrations/registry";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

function byId(overview: Awaited<ReturnType<typeof getExecutiveOverview>>, id: string) {
  const w = overview.workspaces.find((x) => x.id === id);
  if (!w) throw new Error(`workspace ${id} missing`);
  return w;
}

function metric(workspace: { metrics: { key: string; value: number | string | null }[] }, key: string) {
  const m = workspace.metrics.find((x) => x.key === key);
  if (!m) throw new Error(`metric ${key} missing`);
  return m.value;
}

beforeEach(() => {
  // The delegates close over this object, so clear it in place.
  for (const key of Object.keys(state.rows)) delete state.rows[key];
  for (const key of Object.keys(state.reads)) delete state.reads[key];
  state.failing.clear();
  state.connectionReads = 0;
  state.connections = [];
  state.emailProviders = [];
  state.smsProviders = [];
});

describe("executive overview", () => {
  it("covers the fourteen reporting workspaces and never the overview itself", async () => {
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(overview.workspaces.map((w) => w.id)).toEqual([
      "twin", "inbox", "social", "email", "messaging", "crm", "content",
      "campaigns", "automation", "projects", "analytics", "integrations",
      "governance", "system",
    ]);
    expect(overview.generatedAt).toBe(NOW.toISOString());
  });

  it("separates empty from not configured", async () => {
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    // No account, no provider: these are not operational and must not read as "ok".
    expect(byId(overview, "social").status).toBe("not_configured");
    expect(byId(overview, "email").status).toBe("not_configured");
    expect(byId(overview, "messaging").status).toBe("not_configured");
    expect(byId(overview, "integrations").status).toBe("not_configured");
    // Reachable but with no records.
    expect(byId(overview, "crm").status).toBe("empty");
    expect(byId(overview, "twin").status).toBe("empty");
    // No health probe has been recorded, so health is not verified.
    expect(metric(byId(overview, "system"), "health")).toBe("unknown");
    expect(byId(overview, "system").status).toBe("attention");
    expect(overview.attention).toEqual([
      {
        workspaceId: "system",
        label: "Recorded health: unknown",
        count: 1,
        href: "/admin/audit-logs",
        tone: "action",
      },
    ]);
  });

  it("does not count the dev sinks as configured providers", async () => {
    state.emailProviders = [
      { id: "dev-null", enabled: true, configured: true },
      { id: "resend", enabled: true, configured: false },
      { id: "smtp", enabled: false, configured: true },
    ];
    state.smsProviders = [{ id: "dev-null", enabled: true, configured: true }];
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(metric(byId(overview, "email"), "providersConfigured")).toBe(0);
    expect(metric(byId(overview, "messaging"), "smsProvidersConfigured")).toBe(0);
    expect(byId(overview, "email").status).toBe("not_configured");

    state.emailProviders.push({ id: "mailgun", enabled: true, configured: true });
    const configured = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(metric(byId(configured, "email"), "providersConfigured")).toBe(1);
    // A provider the router may try is not the same as a verified delivery.
    expect(byId(configured, "email").status).toBe("unverified");
    expect(byId(configured, "email").note).toMatch(/no verified connection, test or delivery/i);

    state.rows.outboundEmailJob = [{ id: "j1", status: "sent", sentAt: daysAgo(1) }];
    const delivered = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(byId(delivered, "email").status).toBe("ok");
    // The all-time sent counter only decides the status; it is not shown.
    expect(byId(delivered, "email").metrics.some((m) => m.key === "sentEver")).toBe(false);
  });

  it("never reports a workspace as clear on an SMS provider alone", async () => {
    state.smsProviders = [{ id: "textbelt", enabled: true, configured: true }];
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(metric(byId(overview, "messaging"), "smsProvidersConfigured")).toBe(1);
    expect(byId(overview, "messaging").status).toBe("unverified");

    state.rows.socialAccount = [{ id: "w1", platform: "whatsapp", status: "connected" }];
    const connected = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(byId(connected, "messaging").status).toBe("ok");
  });

  it("treats an untested integration as unverified and a passing test as verified", async () => {
    const connectable = INTEGRATIONS.filter((i) => isConnectable(i.mode));
    state.connections = [
      { id: connectable[0].id, enabled: true, configured: true, lastTestOk: null },
    ];
    const untested = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(byId(untested, "integrations").status).toBe("unverified");
    expect(byId(untested, "integrations").metrics.some((m) => m.key === "testOk")).toBe(false);

    state.connections = [
      { id: connectable[0].id, enabled: true, configured: true, lastTestOk: true },
    ];
    const tested = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(byId(tested, "integrations").status).toBe("ok");
  });

  it("reports real counters, faults first, and decisions separately", async () => {
    state.rows.socialAccount = [
      { id: "a1", platform: "facebook", status: "connected" },
      { id: "a2", platform: "instagram", status: "connected" },
      { id: "a3", platform: "whatsapp", status: "expired" },
    ];
    state.rows.socialContentTarget = [{ id: "t1", status: "failed" }];
    state.rows.socialApproval = [{ id: "p1", status: "pending" }, { id: "p2", status: "approved" }];
    state.rows.socialContent = [
      { id: "c1", status: "published", updatedAt: daysAgo(3) },
      { id: "c2", status: "published", updatedAt: daysAgo(40) },
      { id: "c3", status: "draft", updatedAt: daysAgo(1) },
    ];
    state.rows.aiTask = [
      { id: "x1", status: "awaiting-approval" },
      { id: "x2", status: "failed" },
      { id: "x3", status: "processing" },
    ];
    state.rows.opportunity = [
      { id: "o1", stage: "qualified", currency: "USD", value: 1200 },
      { id: "o2", stage: "proposal-sent", currency: "USD", value: 800 },
      { id: "o3", stage: "won", currency: "USD", value: 5000 },
      { id: "o4", stage: "new", currency: "EUR", value: 300 },
    ];
    state.rows.task = [
      { id: "k1", status: "open", dueDate: daysAgo(2) },
      { id: "k2", status: "open", dueDate: new Date(NOW.getTime() + 2 * 24 * 60 * 60 * 1000) },
      { id: "k3", status: "done", dueDate: daysAgo(5) },
    ];
    state.rows.systemHealth = [{ id: "h1", status: "degraded", checkedAt: daysAgo(0) }];

    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);

    expect(metric(byId(overview, "social"), "accountsConnected")).toBe(2);
    expect(metric(byId(overview, "social"), "accountsAttention")).toBe(1);
    expect(metric(byId(overview, "social"), "approvalsPending")).toBe(1);
    expect(metric(byId(overview, "social"), "published30d")).toBe(1);
    expect(metric(byId(overview, "social"), "failedTargets")).toBe(1);
    expect(metric(byId(overview, "social"), "autoReply")).toBe("Off");
    expect(byId(overview, "social").status).toBe("attention");

    expect(metric(byId(overview, "messaging"), "whatsappAccounts")).toBe(0);
    expect(metric(byId(overview, "messaging"), "whatsappAttention")).toBe(1);

    expect(metric(byId(overview, "twin"), "awaitingApproval")).toBe(1);
    expect(metric(byId(overview, "twin"), "failedTasks")).toBe(1);
    expect(metric(byId(overview, "twin"), "activeTasks")).toBe(1);

    // Open pipeline is USD only and excludes won deals.
    expect(metric(byId(overview, "crm"), "pipelineUsd")).toBe(2000);
    expect(metric(byId(overview, "crm"), "openOpportunities")).toBe(3);

    expect(metric(byId(overview, "projects"), "tasksOverdue")).toBe(1);
    expect(metric(byId(overview, "projects"), "tasksDue7d")).toBe(1);
    expect(metric(byId(overview, "projects"), "openTasks")).toBe(2);

    expect(metric(byId(overview, "system"), "health")).toBe("degraded");
    expect(byId(overview, "system").status).toBe("attention");

    // Every fault is listed before any pending decision.
    const faults = overview.attention.filter((a) => a.tone === "attention");
    const decisions = overview.attention.filter((a) => a.tone === "action");
    expect(overview.attention).toEqual([...faults, ...decisions]);
    expect(faults.map((a) => a.label).sort()).toEqual([
      "Accounts needing attention",
      "Failed publishes",
      "Failed tasks",
      "Overdue tasks",
      "Recorded health: degraded",
      "WhatsApp needing attention",
    ]);
    expect(decisions.map((a) => a.label).sort()).toEqual([
      "Awaiting approval",
      "Replies awaiting approval",
      "Social approvals open",
    ]);
    expect(
      overview.attention.find((a) => a.label === "Accounts needing attention")
    ).toMatchObject({ workspaceId: "social", count: 1, href: "/admin/social/accounts" });
  });

  it("omits counters the role may not see and marks the workspace restricted", async () => {
    const overview = await getExecutiveOverview("COMMUNITY_MEMBER", "u1", NOW);
    for (const w of overview.workspaces) {
      expect(w.status).toBe("restricted");
      expect(w.metrics).toEqual([]);
    }

    const assistant = await getExecutiveOverview("EXECUTIVE_ASSISTANT", "u1", NOW);
    expect(byId(assistant, "crm").status).not.toBe("restricted");
    expect(byId(assistant, "integrations").status).toBe("restricted");
    expect(byId(assistant, "social").status).toBe("restricted");
    // A restricted workspace leaks no counter names.
    expect(JSON.stringify(byId(assistant, "integrations"))).not.toMatch(/configured|lastTest/i);
  });

  it("returns null for a counter that fails and unavailable when all fail", async () => {
    state.rows.contact = [{ id: "c1" }];
    state.failing.add("inquiry");
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(metric(byId(overview, "crm"), "contacts")).toBe(1);
    expect(metric(byId(overview, "crm"), "newInquiries")).toBeNull();
    expect(byId(overview, "crm").status).toBe("ok");

    state.failing.add("contact");
    state.failing.add("opportunity");
    state.failing.add("meetingRequest");
    const failed = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(byId(failed, "crm").status).toBe("unavailable");
    expect(byId(failed, "crm").metrics.every((m) => m.value === null)).toBe(true);
    // A failed counter is never an attention item.
    expect(failed.attention.some((a) => a.workspaceId === "crm")).toBe(false);
  });

  it("reads the integration registry once for all three counters", async () => {
    const connectable = INTEGRATIONS.filter((i) => isConnectable(i.mode));
    expect(connectable.length).toBeGreaterThan(0);
    state.connections = [
      { id: connectable[0].id, enabled: true, configured: true, lastTestOk: false },
      { id: connectable[1].id, enabled: false, configured: true, lastTestOk: null },
    ];
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    expect(state.connectionReads).toBe(connectable.length);
    expect(metric(byId(overview, "integrations"), "connectable")).toBe(connectable.length);
    expect(metric(byId(overview, "integrations"), "configured")).toBe(2);
    expect(metric(byId(overview, "integrations"), "enabled")).toBe(1);
    expect(metric(byId(overview, "integrations"), "testFailed")).toBe(1);
    expect(byId(overview, "integrations").status).toBe("attention");
  });

  it("exposes only the declared metric shape", async () => {
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);
    const allowed = new Set(["key", "label", "value", "format", "currency", "tone", "hint", "href"]);
    for (const w of overview.workspaces) {
      for (const m of w.metrics) {
        expect(Object.keys(m).every((k) => allowed.has(k))).toBe(true);
        expect(["count", "currency", "text"]).toContain(m.format);
        expect(["neutral", "good", "action", "attention"]).toContain(m.tone);
      }
    }
  });
});

describe("single-workspace overview", () => {
  it("matches the overview for that workspace and reads nothing else", async () => {
    state.rows.socialAccount = [
      { id: "a1", platform: "facebook", status: "connected" },
      { id: "a2", platform: "instagram", status: "expired" },
    ];
    state.rows.socialContent = [{ id: "c1", status: "scheduled", updatedAt: daysAgo(1) }];

    const social = await getWorkspaceOverview("SUPER_ADMIN", "u1", "social", NOW);
    // Only the social models were touched by the single-workspace call.
    const touched = Object.keys(state.reads).sort();
    const overview = await getExecutiveOverview("SUPER_ADMIN", "u1", NOW);

    expect(social).toEqual(byId(overview, "social"));
    expect(metric(social, "accountsConnected")).toBe(1);
    expect(metric(social, "accountsAttention")).toBe(1);
    expect(social.status).toBe("attention");
    expect(touched).toEqual(
      ["socialAccount", "socialApproval", "socialAutomationState", "socialContent", "socialContentTarget"].sort()
    );
  });

  it("applies the same role gate", async () => {
    const restricted = await getWorkspaceOverview("COMMUNITY_MEMBER", "u1", "social", NOW);
    expect(restricted.status).toBe("restricted");
    expect(restricted.metrics).toEqual([]);
    expect(Object.keys(state.reads)).toEqual([]);
  });

  it("returns null for a counter that fails", async () => {
    state.failing.add("socialContent");
    const social = await getWorkspaceOverview("SUPER_ADMIN", "u1", "social", NOW);
    expect(metric(social, "scheduled")).toBeNull();
    expect(metric(social, "accountsConnected")).toBe(0);
  });

  it("rejects a workspace that does not report counters", async () => {
    await expect(getWorkspaceOverview("SUPER_ADMIN", "u1", "overview", NOW)).rejects.toThrow(
      /Unknown workspace/
    );
  });
});
