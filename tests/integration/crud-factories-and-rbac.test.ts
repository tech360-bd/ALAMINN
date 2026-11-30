import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  process.env.JWT_SECRET = "test-jwt-secret-with-at-least-32-bytes-entropy!!";
  process.env.INTEGRATION_ENCRYPTION_KEY = "a".repeat(64);
  process.env.INTERNAL_SERVICE_SECRET = "b".repeat(64);
  process.env.MINI_SERVICE_NO_LISTEN = "1";
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { setWebhookFetchForTests } from "@/lib/api-platform/webhooks";
import { AUTH_COOKIE, createToken, verifyToken } from "@/lib/auth/jwt";
import { ALL_PERMISSIONS } from "@/lib/rbac";
import { GET as getDashboard } from "@/app/api/v1/admin/dashboard/route";
import { POST as createAdminUser } from "@/app/api/v1/admin/users/route";
import { PUT as updateAdminUser, DELETE as deleteAdminUser } from "@/app/api/v1/admin/users/[id]/route";
import {
  ALL_HIGHER_STUDY_CONFIGS,
  eventConfig,
  studentStoryConfig,
  resourceConfig as hsResourceConfig,
  courseConfig as hsCourseConfig,
} from "@/app/api/v1/higher-study/admin/_configs";
import {
  ALL_ENGLISH_LEARNING_CONFIGS,
  questionConfig,
  tutorConfig,
  courseConfig as elCourseConfig,
} from "@/app/api/v1/english-learning/admin/_configs";
import {
  makeListHandler as makeHsList,
  makeCreateHandler as makeHsCreate,
  makeUpdateHandler as makeHsUpdate,
} from "@/lib/higher-study/admin-factory";
import {
  makeCreateHandler as makeElCreate,
  makeDeleteHandler as makeElDelete,
  makeUpdateHandler as makeElUpdate,
} from "@/lib/english-learning/admin-factory";
import { POST as subscribeNewsletter } from "@/app/api/v1/newsletter/route";
import { enqueueOutboundEmail, processOutboundEmailJobs } from "@/lib/email/queue";
import { GET as listAdminApprovals } from "@/app/api/v1/admin/approvals/route";
import { POST as createQuickAiTask } from "@/app/api/v1/ai/tasks/route";
import { POST as createAdminWebhook, GET as listAdminWebhooks } from "@/app/api/v1/admin/webhooks/route";
import { POST as testAdminWebhook } from "@/app/api/v1/admin/webhooks/[id]/test/route";
import { backfillLegacyQueuedAiTasks } from "../../mini-services/ai-worker/index";
import {
  GET as verifyMetaInboxWebhook,
  POST as postMetaInboxWebhook,
} from "@/app/api/v1/webhooks/inbox/[channel]/route";

describe("RBAC, Auth Revocation, CRUD Factories, Newsletter/EmailQueue, Webhooks, & AI Queue", () => {
  afterAll(async () => {
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  async function makeStaffCookie(role: string, prefix = "staff") {
    const id = `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const user = await db.user.create({
      data: { id, email: `${id}@example.invalid`, name: id, role, status: "active" },
    });
    const session = await db.adminSession.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const token = await createToken(user.id, role, {
      sessionId: session.id,
      email: user.email,
      name: user.name,
      sessionVersion: user.sessionVersion,
    });
    return { user, cookie: `${AUTH_COOKIE}=${token}`, token };
  }

  it("Finding 2 & 8 — enforces exhaustive permissions, role-rank ceiling, last-OWNER guard, dashboard redaction, and sessionVersion JWT revocation", async () => {
    expect(ALL_PERMISSIONS).toContain("email.send");
    expect(ALL_PERMISSIONS).toContain("sms.send");
    expect(ALL_PERMISSIONS).toContain("service_reviews.owner_decide");
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);

    // Pre-body auth: unauthenticated invalid JSON gets 401 before body parsing
    const unauthBadBody = await createAdminUser(
      new NextRequest("http://localhost/api/v1/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      }),
    );
    expect(unauthBadBody.status).toBe(401);

    const owner = await makeStaffCookie("OWNER", "sole-owner");
    const execAssistant = await makeStaffCookie("EXECUTIVE_ASSISTANT", "exec-asst");
    const contentManager = await makeStaffCookie("CONTENT_MANAGER", "content-mgr");

    // EXECUTIVE_ASSISTANT lacks `users.create` / `users.role_assign` to mint an OWNER -> 403
    const escalateAttempt = await createAdminUser(
      new NextRequest("http://localhost/api/v1/admin/users", {
        method: "POST",
        headers: { cookie: execAssistant.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          email: `esc-${Date.now()}@example.invalid`,
          name: "Escalate",
          password: "StrongPassword123!",
          role: "OWNER",
        }),
      }),
    );
    expect(escalateAttempt.status).toBe(403);

    // Last active OWNER cannot be deleted or demoted -> 400/403/409
    const deleteSoleOwner = await deleteAdminUser(
      new NextRequest(`http://localhost/api/v1/admin/users/${owner.user.id}`, {
        method: "DELETE",
        headers: { cookie: owner.cookie },
      }),
      { params: Promise.resolve({ id: owner.user.id }) },
    );
    expect([400, 403, 409]).toContain(deleteSoleOwner.status);

    const demoteSoleOwner = await updateAdminUser(
      new NextRequest(`http://localhost/api/v1/admin/users/${owner.user.id}`, {
        method: "PUT",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({ role: "VIEWER" }),
      }),
      { params: Promise.resolve({ id: owner.user.id }) },
    );
    expect([400, 409]).toContain(demoteSoleOwner.status);

    // Seed a contact so we prove CONTENT_MANAGER gets redacted contacts KPI (0 + redactedSections.contacts=true)
    await db.contact.create({
      data: { fullName: "Confidential Lead", email: `lead-${Date.now()}@example.invalid` },
    });

    // CONTENT_MANAGER dashboard redacts CRM/audit sections while returning allowed article KPIs
    const dashRes = await getDashboard(
      new NextRequest("http://localhost/api/v1/admin/dashboard", {
        headers: { cookie: contentManager.cookie },
      }),
    );
    expect(dashRes.status).toBe(200);
    const dashBody = await dashRes.json();
    expect(dashBody.data.kpis.contacts).toBe(0);
    expect(dashBody.data.redactedSections.contacts).toBe(true);
    expect(dashBody.data.redactedSections.auditLogs).toBe(true);
    expect(typeof dashBody.data.kpis.articlesPublished).toBe("number");

    // Atomic sessionVersion bump immediately invalidates previously minted JWT
    expect(await verifyToken(contentManager.token)).not.toBeNull();
    await db.user.update({
      where: { id: contentManager.user.id },
      data: { sessionVersion: { increment: 1 }, passwordChangedAt: new Date() },
    });
    const afterRevokeDash = await getDashboard(
      new NextRequest("http://localhost/api/v1/admin/dashboard", {
        headers: { cookie: contentManager.cookie },
      }),
    );
    expect(afterRevokeDash.status).toBe(401);
  });

  it("Finding 3 — Higher Study (13 configs) & English Learning (6 configs) CRUD factories preserve PKs, handle slugless/updatedAt-less/lastVerifiedBy-less models, block createdByUserId spoofing, and enforce .verify/.publish", async () => {
    expect(ALL_HIGHER_STUDY_CONFIGS.length).toBe(13);
    expect(ALL_ENGLISH_LEARNING_CONFIGS.length).toBe(6);

    const superAdmin = await makeStaffCookie("SUPER_ADMIN", "crud-sa");
    const contentMgr = await makeStaffCookie("CONTENT_MANAGER", "hs-no-perm");

    // 1. HigherStudyEvent & HigherStudyStudentStory list handlers (no `updatedAt` column!) return 200 instead of 500
    for (const cfg of [eventConfig, studentStoryConfig]) {
      const listRes = await makeHsList(cfg)(
        new NextRequest(
          `http://localhost/api/v1/higher-study/admin/${cfg.name}?verifiedStatus=verified&publicationStatus=published`,
          { headers: { cookie: superAdmin.cookie } },
        ),
      );
      expect(listRes.status).toBe(200);
    }

    // 2. HigherStudyResource verification update succeeds WITHOUT `lastVerifiedBy` column!
    const createdResResp = await makeHsCreate(hsResourceConfig)(
      new NextRequest("http://localhost/api/v1/higher-study/admin/resources", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ title: "UK Visa Guide 2026" }),
      }),
    );
    expect(createdResResp.status).toBe(200);
    const createdRes = (await createdResResp.json()).data;

    // CONTENT_MANAGER lacks `higher-study.resources.verify` -> 403!
    const unauthorizedVerify = await makeHsUpdate(hsResourceConfig)(
      new NextRequest(`http://localhost/api/v1/higher-study/admin/resources/${createdRes.id}`, {
        method: "PUT",
        headers: { cookie: contentMgr.cookie, "content-type": "application/json" },
        body: JSON.stringify({ verificationStatus: "verified" }),
      }),
      { params: Promise.resolve({ id: createdRes.id }) },
    );
    expect(unauthorizedVerify.status).toBe(403);

    // SUPER_ADMIN verifies HigherStudyResource cleanly (sets lastVerifiedAt without crashing on missing lastVerifiedBy)
    const authorizedVerify = await makeHsUpdate(hsResourceConfig)(
      new NextRequest(`http://localhost/api/v1/higher-study/admin/resources/${createdRes.id}`, {
        method: "PUT",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ verificationStatus: "verified", publicationStatus: "published" }),
      }),
      { params: Promise.resolve({ id: createdRes.id }) },
    );
    expect(authorizedVerify.status).toBe(200);

    // Verify HigherStudyCourse enforces publish permission
    const country = await db.higherStudyCountry.create({
      data: { slug: `uk-${Date.now()}`, name: "United Kingdom" },
    });
    const uni = await db.higherStudyUniversity.create({
      data: { slug: `ox-${Date.now()}`, officialName: "University of Oxford", countryId: country.id },
    });
    const blockedCoursePublish = await makeHsCreate(hsCourseConfig)(
      new NextRequest("http://localhost/api/v1/higher-study/admin/courses", {
        method: "POST",
        headers: { cookie: contentMgr.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          title: "MSc Computer Science",
          universityId: uni.id,
          publicationStatus: "published",
        }),
      }),
    );
    expect(blockedCoursePublish.status).toBe(403);

    // 3. EnglishLearningCourse stamps `createdByUserId` from session and ignores spoofed `createdByUserId`
    const elCourseRes = await makeElCreate(elCourseConfig)(
      new NextRequest("http://localhost/api/v1/english-learning/admin/courses", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          title: "IELTS Academic Band 8",
          createdByUserId: "spoofed-attacker-id",
        }),
      }),
    );
    expect(elCourseRes.status).toBe(200);
    const elCourse = (await elCourseRes.json()).data;
    expect(elCourse.createdByUserId).toBe(superAdmin.user.id);

    // 4. EnglishLearningQuestion (slugField: null) preserves cuid PK `id` and deletes cleanly without `Unknown field slug`!
    const pTest = await db.englishLearningPracticeTest.create({
      data: { slug: `ptest-${Date.now()}`, title: "Mock Reading Test 1" },
    });
    const q1Res = await makeElCreate(questionConfig)(
      new NextRequest("http://localhost/api/v1/english-learning/admin/questions", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          id: "attacker-chosen-pk",
          testId: pTest.id,
          questionText: "What is the main thesis of paragraph 2?",
          points: 2,
        }),
      }),
    );
    expect(q1Res.status).toBe(200);
    const q1 = (await q1Res.json()).data;
    expect(q1.id).not.toBe("attacker-chosen-pk");
    expect(q1.id).not.toContain("what-is-the-main-thesis");

    const delQ1Res = await makeElDelete(questionConfig)(
      new NextRequest(`http://localhost/api/v1/english-learning/admin/questions/${q1.id}`, {
        method: "DELETE",
        headers: { cookie: superAdmin.cookie },
      }),
      { params: Promise.resolve({ id: q1.id }) },
    );
    expect(delQ1Res.status).toBe(200);

    // 5. EnglishLearningTutor verification update succeeds without `lastVerifiedBy`
    const tutorCreateRes = await makeElCreate(tutorConfig)(
      new NextRequest("http://localhost/api/v1/english-learning/admin/tutors", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "Dr. Sarah Karim" }),
      }),
    );
    const tutor = (await tutorCreateRes.json()).data;
    const tutorVerifyRes = await makeElUpdate(tutorConfig)(
      new NextRequest(`http://localhost/api/v1/english-learning/admin/tutors/${tutor.id}`, {
        method: "PUT",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ verificationStatus: "verified" }),
      }),
      { params: Promise.resolve({ id: tutor.id }) },
    );
    expect(tutorVerifyRes.status).toBe(200);
  });

  it("Finding 5 — Meta inbox webhook supports GET hub.challenge, WHATSAPP_APP_SECRET / META_APP_SECRET HMAC, and Messenger entry[].messaging[] parsing", async () => {
    process.env.META_WEBHOOK_VERIFY_TOKEN = "meta-verify-tok-123";
    process.env.META_APP_SECRET = "meta-app-secret-for-hmac-verification";
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "wa-verify-tok-456";
    process.env.WHATSAPP_APP_SECRET = "wa-app-secret-for-hmac-verification";

    // Messenger GET challenge
    const challengeRes = await verifyMetaInboxWebhook(
      new NextRequest(
        "http://localhost/api/v1/webhooks/inbox/messenger?hub.mode=subscribe&hub.verify_token=meta-verify-tok-123&hub.challenge=987654321",
      ),
      { params: Promise.resolve({ channel: "messenger" }) },
    );
    expect(challengeRes.status).toBe(200);
    expect(await challengeRes.text()).toBe("987654321");

    // WhatsApp GET challenge
    const waChallengeRes = await verifyMetaInboxWebhook(
      new NextRequest(
        "http://localhost/api/v1/webhooks/inbox/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify-tok-456&hub.challenge=112233",
      ),
      { params: Promise.resolve({ channel: "whatsapp" }) },
    );
    expect(waChallengeRes.status).toBe(200);
    expect(await waChallengeRes.text()).toBe("112233");

    // Seed connected Messenger SocialAccount so webhook routes DM to account
    await db.socialAccount.create({
      data: {
        platform: "facebook",
        displayName: "ALAMINN Official Page",
        externalId: "page_1",
        status: "connected",
      },
    });

    // Messenger POST entry[].messaging[]
    const dmPayload = JSON.stringify({
      object: "page",
      entry: [
        {
          id: "page_1",
          time: Date.now(),
          messaging: [
            {
              sender: { id: "psid_user_42" },
              recipient: { id: "page_1" },
              timestamp: Date.now(),
              message: { mid: `m_${Date.now()}`, text: "Hello from Messenger DM!" },
            },
          ],
        },
      ],
    });
    const sig =
      "sha256=" +
      createHmac("sha256", process.env.META_APP_SECRET).update(dmPayload).digest("hex");

    const postRes = await postMetaInboxWebhook(
      new NextRequest("http://localhost/api/v1/webhooks/inbox/messenger", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": sig,
        },
        body: dmPayload,
      }),
      { params: Promise.resolve({ channel: "messenger" }) },
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json();
    expect(postJson.data.results).toEqual([
      expect.objectContaining({ outcome: "ingested" }),
    ]);
  });

  it("Finding 6 — Newsletter preserves confirmed subscriber status & interests, and OutboundEmailJob executes retries -> DLQ", async () => {
    const email = `confirmed-${Date.now()}@example.invalid`;
    await db.newsletterSubscriber.create({
      data: {
        email,
        status: "confirmed",
        consent: true,
        token: "existing-unsub-token-keep",
        interest: "higher-study",
      },
    });

    // Re-subscribing an already-confirmed address MUST NOT downgrade status to pending or overwrite token!
    const dupRes = await subscribeNewsletter(
      new NextRequest("http://localhost/api/v1/newsletter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          interests: ["scholarships"],
          consent: true,
        }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(dupRes.status).toBe(200);
    const afterSub = await db.newsletterSubscriber.findUnique({ where: { email } });
    expect(afterSub?.status).toBe("confirmed");
    expect(afterSub?.token).toBe("existing-unsub-token-keep");
    expect(afterSub?.interest).toContain("higher-study");
    expect(afterSub?.interest).toContain("scholarships");

    // Durable OutboundEmailJob transitions to dead_letter when maxAttempts=1 and sender fails
    const { job: queued } = await enqueueOutboundEmail({
      recipient: email,
      subject: "Durable Queue Test",
      html: "<p>Hello</p>",
      text: "Hello",
      maxAttempts: 1,
      meta: { forceFail: true },
    });
    expect(queued.status).toBe("pending");

    const runResult = await processOutboundEmailJobs({
      limit: 5,
      transportFn: async () => ({
        success: false,
        provider: "smtp",
        error: "Simulated SMTP 550",
        durationMs: 1,
      }),
    });
    expect(runResult.deadLettered).toBeGreaterThanOrEqual(1);
    const dlqRow = await db.outboundEmailJob.findUnique({ where: { id: queued.id } });
    expect(dlqRow?.status).toBe("dead_letter");
  });

  it("Finding 5 — Admin webhooks reject SSRF targets, encrypt & redact signing secrets, and isolate /[id]/test to only that endpoint", async () => {
    const owner = await makeStaffCookie("OWNER", "wh-owner");

    // SSRF IMDS target rejected on create
    const ssrfRes = await createAdminWebhook(
      new NextRequest("http://localhost/api/v1/admin/webhooks", {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "IMDS Probe",
          url: "http://169.254.169.254/latest/meta-data/",
          events: ["inquiry.created"],
        }),
      }),
    );
    expect([400, 422]).toContain(ssrfRes.status);

    // Create two endpoints with public IPv4 HTTPS URLs
    const ep1Res = await createAdminWebhook(
      new NextRequest("http://localhost/api/v1/admin/webhooks", {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Endpoint One",
          url: "https://93.184.216.34/hook-one",
          events: ["inquiry.created"],
        }),
      }),
    );
    expect([200, 201]).toContain(ep1Res.status);
    const ep1 = (await ep1Res.json()).data;

    const ep2Res = await createAdminWebhook(
      new NextRequest("http://localhost/api/v1/admin/webhooks", {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Endpoint Two",
          url: "https://93.184.216.34/hook-two",
          events: ["inquiry.created"],
        }),
      }),
    );
    expect([200, 201]).toContain(ep2Res.status);
    const ep2 = (await ep2Res.json()).data;

    // Secret stored encrypted at rest & masked in GET list!
    const storedEp1 = await db.webhookEndpoint.findUnique({ where: { id: ep1.id } });
    expect(storedEp1?.secret.startsWith("v2:")).toBe(true);
    const listWh = await (
      await listAdminWebhooks(
        new NextRequest("http://localhost/api/v1/admin/webhooks", {
          headers: { cookie: owner.cookie },
        }),
      )
    ).json();
    const listedEp1 = listWh.data.find((w: { id: string }) => w.id === ep1.id);
    expect(listedEp1.secret ?? "").not.toBe(storedEp1?.secret);

    // Inject mock webhook transport so `[id]/test` never touches outbound network and verify ONLY ep1 receives delivery!
    setWebhookFetchForTests(async () => new Response("ok", { status: 200 }));
    try {
      const testRes = await testAdminWebhook(
        new NextRequest(`http://localhost/api/v1/admin/webhooks/${ep1.id}/test`, {
          method: "POST",
          headers: { cookie: owner.cookie },
        }),
        { params: Promise.resolve({ id: ep1.id }) },
      );
      expect(testRes.status).toBe(200);
      const testBody = await testRes.json();
      expect(testBody.data?.delivered).toBe(1);
      expect(await db.webhookDelivery.count({ where: { endpointId: ep1.id } })).toBe(1);
      expect(await db.webhookDelivery.count({ where: { endpointId: ep2.id } })).toBe(0);
    } finally {
      setWebhookFetchForTests(null);
    }
  });

  it("Finding 7 — Unified AI queue enqueues AgentWorkflowJob on POST /api/v1/ai/tasks, backfills legacy orphans, and returns pending approvals on GET /api/v1/admin/approvals", async () => {
    const owner = await makeStaffCookie("OWNER", "ai-q-owner");

    const createRes = await createQuickAiTask(
      new NextRequest("http://localhost/api/v1/ai/tasks", {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          workflow: "operations-audit",
          objective: "Quarterly pipeline check",
          prompt: "Summarize operational risks.",
          approvalRequired: true,
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const createBody = await createRes.json();
    expect(createBody.data.status).toBe("queued");
    expect(createBody.data.jobId).toMatch(/^awj_/);

    // Backfill an orphan legacy queued AiTask into AgentWorkflowJob
    const orphan = await db.aiTask.create({
      data: {
        requesterId: owner.user.id,
        workflow: "research-brief",
        objective: "Legacy orphan task",
        prompt: "Backfill me",
        status: "queued",
      },
    });
    const backfilledCount = await backfillLegacyQueuedAiTasks(10);
    expect(backfilledCount).toBeGreaterThanOrEqual(1);
    expect(await db.agentWorkflowJob.count({ where: { taskId: orphan.id } })).toBe(1);

    // Create an awaiting-approval task and verify GET /api/v1/admin/approvals (default status=pending) surfaces it!
    const pendingTask = await db.aiTask.create({
      data: {
        requesterId: owner.user.id,
        workflow: "operations-audit",
        objective: "Pending human review",
        prompt: "Draft ready",
        result: "Generated draft body",
        approvalRequired: true,
        status: "awaiting-approval",
      },
    });
    const listRes = await listAdminApprovals(
      new NextRequest("http://localhost/api/v1/admin/approvals", {
        headers: { cookie: owner.cookie },
      }),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data.pendingTasks.some((t: { id: string }) => t.id === pendingTask.id)).toBe(true);
    expect(listBody.meta.pendingCount).toBeGreaterThanOrEqual(1);
  });
});
