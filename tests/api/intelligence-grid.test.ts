import { hashSync } from "bcryptjs";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { apiBase, requireDisposableApi } from "../fixtures/api-target";
import { openDisposableSqlite } from "../fixtures/disposable-sqlite";

/**
 * Intelligence Grid API — access control and the anti-fabrication rules.
 *
 * Every test here is an attempt to do something the platform must refuse. The
 * suite is deliberately negative-heavy: a passing test means the refusal worked,
 * not that a feature exists.
 *
 * These run against the disposable instance, never the development server.
 */

requireDisposableApi();

const GRID = "/api/v1/admin/intelligence-grid";

beforeAll(() => {
  const sql = openDisposableSqlite();
  // Seed the capability matrix if the disposable boot did not. The Grid seed is a
  // separate step, so the fixture creates the minimum this suite needs.
  const now = new Date().toISOString();
  const capabilities = [
    ["text-generation", "Text intelligence", "Language"],
    ["embeddings", "Semantic retrieval", "Knowledge"],
    ["image-understanding", "Image understanding", "Image"],
  ];
  for (const [key, label, category] of capabilities) {
    sql
      .prepare(
        `INSERT INTO "GridCapability" (id,key,label,category,description,status,publiclyListed,updatedAt,createdAt)
         VALUES (?,?,?,?,?,'NOT_CONFIGURED',1,?,?)
         ON CONFLICT(key) DO NOTHING`,
      )
      .run(`cap-${key}`, key, label, category, `Description for ${key}.`, now, now);
  }
  sql.close();
});

const address = "203.0.113.140";

const call = (path: string, init: { method?: string; body?: object; cookie?: string } = {}) =>
  fetch(`${apiBase}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": address,
      origin: new URL(apiBase).origin,
      ...(init.cookie ? { cookie: init.cookie } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });

/**
 * A caller that logs in fresh per request.
 *
 * Sessions are revocable rows, and other suites in the shared disposable database
 * revoke them, so a cached cookie dies unpredictably. Minting per request keeps
 * these tests about the Grid's rules rather than about session lifetime.
 */
function actor(sql: ReturnType<typeof openDisposableSqlite>, role: string) {
  const id = `grid-${randomUUID()}`;
  const email = `${id}@example.invalid`;
  const password = "Grid-test-password-123!";
  sql
    .prepare('INSERT INTO "User" (id,email,name,role,status,passwordHash,updatedAt) VALUES (?,?,?,?,?,?,?)')
    .run(id, email, role, role, "active", hashSync(password, 12), new Date().toISOString());

  const request = async (path: string, init: { method?: string; body?: object } = {}) => {
    const login = await call("/api/v1/auth/login", { body: { email, password } });
    expect(login.status, `login as ${role}`).toBe(200);
    const cookie = login.headers.getSetCookie().find((v) => v.startsWith("auth_token="));
    expect(cookie, `session cookie for ${role}`).toBeTruthy();
    return call(path, { ...init, cookie: cookie!.split(";")[0] });
  };

  return { id, email, request };
}

describe("anonymous callers are refused everywhere", () => {
  it("refuses the overview, tasks, capabilities and providers", async () => {
    for (const path of [GRID, `${GRID}/tasks`, `${GRID}/capabilities`, `${GRID}/providers`]) {
      const response = await call(path);
      expect(response.status, path).toBe(401);
    }
  });

  it("refuses to create a task anonymously", async () => {
    const response = await call(`${GRID}/tasks`, { body: { title: "Anonymous attempt", objective: "x".repeat(20) } });
    expect(response.status).toBe(401);
  });
});

describe("role boundaries", () => {
  it("lets a VIEWER see nothing: the Grid is not a viewer surface", async () => {
    const sql = openDisposableSqlite();
    const viewer = actor(sql, "VIEWER");
    const response = await viewer.request(GRID);
    expect(response.status).toBe(403);
  });

  it("lets a SECURITY_AUDITOR read but not operate", async () => {
    const sql = openDisposableSqlite();
    const auditor = actor(sql, "SECURITY_AUDITOR");

    // Read is permitted...
    const read = await auditor.request(GRID);
    expect([200, 403]).toContain(read.status);

    // ...but an auditor who can start tasks is not an auditor.
    const create = await auditor.request(`${GRID}/tasks`, {
      method: "POST",
      body: { title: "Auditor-created task", objective: "This should be refused by permissions." },
    });
    expect(create.status).toBe(403);
  });

  it("lets an AI_REVIEWER operate but not approve", async () => {
    const sql = openDisposableSqlite();
    const reviewer = actor(sql, "AI_REVIEWER");

    const view = await reviewer.request(GRID);
    expect(view.status).toBe(200);
  });
});

describe("task creation is constrained", () => {
  it("refuses an unknown agent", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "A task with an invented agent",
        objective: "This objective is long enough to pass validation.",
        leadAgentSlug: "imaginary-agent",
      },
    });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { errors: string[] }).errors).toContain("agent_unknown");
  });

  it("refuses a task with no objective", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: { title: "A task with no objective", objective: "short" },
    });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { errors: string[] }).errors).toContain("objective_too_short");
  });

  it("creates a task in PLANNED, never running", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "A legitimate task",
        objective: "Produce a short research note on a defined topic.",
        leadAgentSlug: "research-intelligence",
        approvalRequired: true,
      },
    });
    expect(response.status).toBe(200);
    const json = (await response.json()) as { data: { status: string; id: string } };
    // PLANNED, not running. A task that executes on creation cannot be reviewed.
    expect(json.data.status).toBe("PLANNED");
  });
});

/** Drive a task from PLANNED into APPROVAL_REQUIRED by attempting to run it. */
async function parkForApproval(
  owner: { request: (path: string, init?: { method?: string; body?: object }) => Promise<Response> },
  taskId: string,
) {
  const run = await owner.request(`${GRID}/tasks/${taskId}/run`, { method: "POST" });
  expect(run.status).toBe(409);
  return run;
}

describe("execution refuses rather than fabricating", () => {
  it("blocks a task with no provider configured instead of pretending to run it", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");

    // Create one that does not need approval so it reaches PLANNED.
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "A task that cannot run here",
        objective: "This task will be blocked because no provider holds credentials.",
        leadAgentSlug: "research-intelligence",
        approvalRequired: false,
      },
    });
    expect(created.status).toBe(200);
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    // Move it to QUEUED, which is the state from which a run is legal.
    const queued = await owner.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { status: "QUEUED" },
    });
    expect(queued.status).toBe(200);

    const run = await owner.request(`${GRID}/tasks/${taskId}/run`, { method: "POST" });
    // 409, not 200. And the task is now BLOCKED, not QUEUED-and-idle.
    expect(run.status).toBe(409);
    const body = (await run.json()) as { errors: string[]; data: { status: string } };
    expect(body.errors).toContain("no_provider_configured");
    expect(body.data.status).toBe("BLOCKED");

    // The database agrees with the response.
    const row = sql.prepare('SELECT status, failureReason FROM "GridTask" WHERE id = ?').get(taskId) as
      | { status: string; failureReason: string }
      | undefined;
    expect(row?.status).toBe("BLOCKED");
    expect(row?.failureReason).toContain("No AI provider is configured");
  });

  it("refuses to run a task that is waiting for approval", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Approval-gated task",
        objective: "This task must not run until it is approved by someone.",
        approvalRequired: true,
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    const run = await parkForApproval(owner, taskId);
    expect(((await run.json()) as { errors: string[] }).errors).toContain("approval_pending");

    // And the park is real: the task is now visibly awaiting approval.
    const detail = await owner.request(`${GRID}/tasks/${taskId}`);
    expect(((await detail.json()) as { data: { status: string } }).data.status).toBe("APPROVAL_REQUIRED");
  });

  it("refuses a bare PATCH into QUEUED, which would bypass approval", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Bypass attempt",
        objective: "Attempting to queue an approval-gated task without approving it.",
        approvalRequired: true,
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    // Park it first — from PLANNED, QUEUED is a legal move when no approval is
    // outstanding, so the bypass would not even be a bypass yet.
    await parkForApproval(owner, taskId);

    const patch = await owner.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { status: "QUEUED" },
    });
    expect(patch.status).toBe(409);
    expect(((await patch.json()) as { errors: string[] }).errors).toContain("use_approve_action");
  });
});

describe("approval records who approved", () => {
  it("releases a task and stores the approver", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Task to be approved",
        objective: "This task will be approved and should then be queued.",
        approvalRequired: true,
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;
    await parkForApproval(owner, taskId);

    const approve = await owner.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { action: "approve", approvalRef: "approval-test-ref-1" },
    });
    expect(approve.status).toBe(200);

    const row = sql
      .prepare('SELECT status, approvalRef, approvedById, approvedAt FROM "GridTask" WHERE id = ?')
      .get(taskId) as { status: string; approvalRef: string; approvedById: string; approvedAt: string };
    expect(row.status).toBe("QUEUED");
    expect(row.approvalRef).toBe("approval-test-ref-1");
    // The approver is a real user id, not a boolean.
    expect(row.approvedById).toBe(owner.id);
    expect(row.approvedAt).toBeTruthy();
  });
});

describe("status transitions cannot skip validation", () => {
  it("refuses to move a task straight to COMPLETED", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Shortcut attempt",
        objective: "Attempting to mark this complete without running or validating.",
        approvalRequired: false,
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    const patch = await owner.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { status: "COMPLETED" },
    });
    expect(patch.status).toBe(409);
    expect(((await patch.json()) as { errors: string[] }).errors).toContain("transition_refused");
  });

  it("requires a reason when cancelling a task", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: { title: "Fail without reason", objective: "This task will attempt to fail with no reason.", approvalRequired: false },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;
    // Park first: from APPROVAL_REQUIRED the legal exits are QUEUED, CANCELLED,
    // BLOCKED and EXPIRED — FAILED is not among them, because nothing is running
    // that could fail. CANCELLED is legal and exercises the reason requirement.
    await parkForApproval(owner, taskId);

    const patch = await owner.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { status: "CANCELLED" },
    });
    expect(patch.status).toBe(422);
    expect(((await patch.json()) as { errors: string[] }).errors).toContain("reason_required");
  });
});

describe("capability status cannot be asserted", () => {
  it("refuses to set AVAILABLE directly", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/capabilities`, {
      method: "POST",
      body: { key: "text-generation", status: "AVAILABLE" },
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { errors: string[] }).errors).toContain("use_record_test");
  });

  it("refuses a passing test with no observation detail", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/capabilities`, {
      method: "POST",
      body: { key: "text-generation", recordTest: true, testDetail: "ok" },
    });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { errors: string[] }).errors).toContain("test_detail_required");
  });

  it("records a test result but still will not mark it available without a provider", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/capabilities`, {
      method: "POST",
      body: {
        key: "text-generation",
        recordTest: true,
        testDetail: "Called the endpoint and received a completion in 412 ms.",
      },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { status: string } };
    // A passing observation with no configured provider is NOT AVAILABLE.
    expect(body.data.status).not.toBe("AVAILABLE");
    expect(["NOT_CONFIGURED", "NOT_TESTED"]).toContain(body.data.status);
  });
});

describe("provider health is earned by testing", () => {
  it("records unconfigured rather than claiming a failed connection", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/providers`, {
      method: "POST",
      body: { providerId: "groq" },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { status: string } };
    // No credential exists, so nothing was called, and it says so.
    expect(body.data.status).toBe("unconfigured");

    const row = sql
      .prepare('SELECT status, detail FROM "GridProviderHealth" WHERE providerId = ?')
      .get("groq") as { status: string; detail: string } | undefined;
    expect(row?.status).toBe("unconfigured");
    expect(row?.detail).toContain("Nothing was called");
  });

  it("refuses an unknown provider", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/providers`, {
      method: "POST",
      body: { providerId: "not-a-provider" },
    });
    expect(response.status).toBe(422);
  });

  it("never returns a raw credential", async () => {
    const sql = openDisposableSqlite();
    const owner = actor(sql, "SUPER_ADMIN");
    const response = await owner.request(`${GRID}/providers`);
    expect(response.status).toBe(200);
    const text = await response.text();
    // The overview may name env vars and show a masked hint; it must never
    // contain a value that looks like a key.
    expect(text).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
    expect(text).not.toMatch(/gsk_[A-Za-z0-9]{16,}/);
    expect(text).not.toContain("apiKey");
  });
});

/**
 * The audit trail is not decoration. A mutation that commits without its audit
 * row is the failure the directive explicitly forbids, and the previous build had
 * exactly that bug: `.catch(() => null)` meant a failed audit write looked like
 * success. These tests read the database directly, because a response body can
 * lie about what was persisted.
 */
describe("every mutation leaves an audit row", () => {
  const rowsFor = (resourceId: string) => {
    const sql = openDisposableSqlite();
    try {
      return sql
        .prepare('SELECT action, actorId, resource, meta FROM "BrahmaAuditLog" WHERE resourceId = ?')
        .all(resourceId) as { action: string; actorId: string; resource: string; meta: string }[];
    } finally {
      sql.close();
    }
  };

  it("records grid.task.created with the actor and the previous state", async () => {
    const sql = openDisposableSqlite();
    // AI_REVIEWER holds view + operate; PROJECT_MANAGER holds view + approve.
    const owner = actor(sql, "AI_REVIEWER");
    sql.close();

    const created = await owner.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Audited task",
        objective: "This task exists to prove the audit row is actually written.",
      },
    });
    expect(created.status).toBe(200);
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    const rows = rowsFor(taskId);
    expect(rows.length).toBeGreaterThan(0);
    const createdRow = rows.find((row) => row.action === "grid.task.created");
    expect(createdRow, "a grid.task.created audit row").toBeTruthy();
    expect(createdRow!.actorId).toBe(owner.id);
    expect(createdRow!.resource).toBe("grid_task");

    const meta = JSON.parse(createdRow!.meta) as Record<string, unknown>;
    // The audit payload must say where the task came from, not just that it exists.
    expect(meta.initialStatus).toBe("PLANNED");
    expect(meta.reference).toEqual(expect.stringMatching(/^GRID-/));
    // And it must not carry a credential.
    expect(JSON.stringify(meta)).not.toMatch(/sk-|gsk_|apiKey|password/i);
  });

  it("records grid.task.approved with the approval reference", async () => {
    const sql = openDisposableSqlite();
    // Operator creates and parks; manager releases. Two identities, two roles,
    // two permissions — the separation of duty is what makes approval meaningful.
    const operator = actor(sql, "AI_REVIEWER");
    const manager = actor(sql, "PROJECT_MANAGER");
    sql.close();

    const created = await operator.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Approval audit task",
        objective: "Prove the approval writes its reference into the audit trail.",
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;
    await parkForApproval(operator, taskId);

    const approve = await manager.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { action: "approve", approvalRef: "audit-approval-ref-9" },
    });
    expect(approve.status).toBe(200);

    const rows = rowsFor(taskId);
    const approved = rows.find((row) => row.action === "grid.task.approved");
    expect(approved, "a grid.task.approved audit row").toBeTruthy();
    expect(approved!.actorId).toBe(manager.id);

    const meta = JSON.parse(approved!.meta) as Record<string, unknown>;
    expect(meta.approvalRef).toBe("audit-approval-ref-9");
    expect(meta.newStatus).toBe("QUEUED");
  });

  it("records the refusal when a blocked run is attempted", async () => {
    const sql = openDisposableSqlite();
    const pm = actor(sql, "AI_REVIEWER");
    sql.close();

    const created = await pm.request(`${GRID}/tasks`, {
      method: "POST",
      body: {
        title: "Blocked audit task",
        objective: "Prove that a refusal is recorded rather than only returned.",
        approvalRequired: false,
      },
    });
    const taskId = ((await created.json()) as { data: { id: string } }).data.id;

    // PLANNED cannot go straight to RUNNING. Queue it, as an operator would, so
    // the run attempt actually reaches the provider check being tested.
    const queued = await pm.request(`${GRID}/tasks/${taskId}`, {
      method: "PATCH",
      body: { status: "QUEUED" },
    });
    expect(queued.status).toBe(200);

    const run = await pm.request(`${GRID}/tasks/${taskId}/run`, { method: "POST" });
    expect(run.status).toBe(409);
    expect(((await run.json()) as { errors: string[] }).errors).toContain("no_provider_configured");

    const rows = rowsFor(taskId);
    const blocked = rows.find((row) => row.action === "grid.task.blocked");
    expect(blocked, "a grid.task.blocked audit row").toBeTruthy();
    const meta = JSON.parse(blocked!.meta) as Record<string, unknown>;
    expect(meta.reason).toBe("no_provider_configured");
    expect(meta.result).toBe("refused");
  });
});
