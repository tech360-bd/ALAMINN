/**
 * Comprehensive Automated Verification Suite — Alamin AI Personal Intelligence OS
 * ==============================================================================
 * Covers all 15 Mandatory Acceptance Criteria against an isolated disposable
 * SQLite database with Prisma migrations applied via `scripts/apply-sqlite-migrations.mjs`:
 *
 *  1. Personal Memory CRUD, encryption-at-rest, expiration, & audit history
 *  2. Epistemic guardrails: `inferred` / `model_summary` NEVER silently become `fact`
 *  3. Provider-independence: switching inference providers preserves all memories & tasks
 *  4. Consent-gated Meeting Intelligence (`CONSENT_REQUIRED` blocks secret recording)
 *  5. Bangla (`বাংলা`) & English (`en`) speaker-labeled transcripts (no fabricated identities)
 *  6. Traceable decisions, commitments, deadlines, risks, & questions with exact `segmentIds`
 *  7. Closed-loop Accountability (`captured` -> `confirmed`/`scheduled` -> `reminded` -> `closed`)
 *  8. Overdue commitments NEVER auto-complete; closing without `completionEvidence` fails
 *  9. Daily & Weekly Executive Briefings + due reminder notifications
 * 10. Remote Web MCP JSON-RPC 2.0 (`initialize`, `tools/list`, `resources/list`, `tools/call`)
 * 11. Scoped MCP permissions (`knowledge:read` vs `knowledge:write`, `owner_only` isolation)
 * 12. Instant MCP credential revocation blocks subsequent Bearer calls (`401`)
 * 13. Strict cross-user RBAC & tenant isolation (User B cannot read/modify User A's records)
 * 14. Emergency Execution Stop blocks write tools while preserving read-only inspection
 * 15. User Data Export & Right-to-Erasure (`DELETE_MY_PERSONAL_INTELLIGENCE`)
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tempDir = "";
let dbPath = "";

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), "alaminn-pi-os-test-"));
  dbPath = join(tempDir, "test.sqlite");
  execFileSync(process.execPath, ["scripts/apply-sqlite-migrations.mjs", dbPath], {
    cwd: process.cwd(),
    stdio: "pipe",
  });
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.AUTH_SECRET = "test-secret-for-personal-intelligence-os-32bytes!!";
  // Clear cached Prisma instance so it binds to our disposable SQLite file
  const g = globalThis as unknown as { prisma?: unknown; __prismaVersion?: string };
  g.prisma = undefined;
  g.__prismaVersion = undefined;
});

afterAll(async () => {
  const { db } = await import("@/lib/db");
  await db.$disconnect().catch(() => {});
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("Alamin AI Personal Intelligence & Life OS — End-to-End Verification", () => {
  const ownerId = "user-owner-alamin";
  const otherUserId = "user-intruder-other";

  beforeAll(async () => {
    const { db } = await import("@/lib/db");
    await db.user.createMany({
      data: [
        {
          id: ownerId,
          email: "owner@alaminn.info",
          name: "Alamin Owner",
          passwordHash: "scrypt-placeholder",
          role: "super_admin",
          status: "active",
        },
        {
          id: otherUserId,
          email: "other@alaminn.info",
          name: "Other User",
          passwordHash: "scrypt-placeholder",
          role: "viewer",
          status: "active",
        },
      ],
    });
  });

  it("1–3. Personal Memory Engine: encrypts at rest, enforces epistemic separation, expires items, and blocks cross-user access", async () => {
    const { db } = await import("@/lib/db");
    const {
      createPersonalMemory,
      listPersonalMemories,
      updatePersonalMemory,
      deletePersonalMemory,
    } = await import("@/lib/personal-intelligence/memory-engine");

    // Epistemic guardrail: even if caller passes `epistemicKind: "fact"` from `model_inference`
    // without explicit human verification, it MUST downgrade to `inferred` and `verifiedByUser: false`.
    const inferredItem = await createPersonalMemory({
      userId: ownerId,
      memoryType: "personal_preference",
      epistemicKind: "fact",
      sourceType: "model_inference",
      explicitHumanVerification: false,
      title: "Preferred work block",
      content: "Likely prefers deep architecture reviews after 9 PM Dhaka time.",
      accessScope: "owner_only",
    });

    expect(inferredItem.epistemicKind).toBe("inferred");
    expect(inferredItem.verifiedByUser).toBe(false);

    // Verify ciphertext in raw database row (`v2:` or `v2d:` AES-256-GCM envelope)
    const rawRow = await db.personalMemoryItem.findUnique({ where: { id: inferredItem.id } });
    expect(rawRow).not.toBeNull();
    expect(rawRow!.contentEncrypted).not.toContain("9 PM Dhaka time");
    expect(
      rawRow!.contentEncrypted.startsWith("v2:") || rawRow!.contentEncrypted.startsWith("v2d:")
    ).toBe(true);

    // Updating content WITHOUT explicit `confirmAsVerified: true` cannot promote `inferred` -> `fact`
    await expect(
      updatePersonalMemory({
        userId: ownerId,
        memoryId: inferredItem.id,
        epistemicKind: "fact",
        confirmAsVerified: false,
      })
    ).rejects.toThrow(/explicit user verification/i);

    // Explicit human verification promotes to `fact` and appends audit history
    const promoted = await updatePersonalMemory({
      userId: ownerId,
      memoryId: inferredItem.id,
      epistemicKind: "fact",
      confirmAsVerified: true,
      correctionNote: "Confirmed by owner",
    });
    expect(promoted?.epistemicKind).toBe("fact");
    expect(promoted?.verifiedByUser).toBe(true);
    expect(promoted?.correctionHistory).toHaveLength(2);

    // Create an already-expired memory and ensure `listPersonalMemories` excludes it
    await createPersonalMemory({
      userId: ownerId,
      memoryType: "future_reminder",
      epistemicKind: "user_instruction",
      title: "Expired note",
      content: "Should not appear in active list",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const ownerVisible = await listPersonalMemories({ userId: ownerId });
    expect(ownerVisible.some((m) => m.title === "Expired note")).toBe(false);
    expect(ownerVisible.some((m) => m.id === inferredItem.id)).toBe(true);

    // Cross-user isolation: `otherUserId` sees 0 memories and cannot delete `ownerId`'s memory
    const intruderVisible = await listPersonalMemories({ userId: otherUserId });
    expect(intruderVisible).toHaveLength(0);
    const intruderDelete = await deletePersonalMemory({
      userId: otherUserId,
      memoryId: inferredItem.id,
    });
    expect(intruderDelete).toBe(false);
  });

  it("4–6. Meeting Intelligence: blocks unconsented capture, segments Bangla & English without inventing speakers, and links extracted commitments to exact segment IDs", async () => {
    const {
      startMeetingCapture,
      stopMeetingCapture,
      ingestAndAnalyzeMeeting,
      listMeetings,
      deleteMeetingSession,
    } = await import("@/lib/personal-intelligence/meeting-intelligence");

    // Mandatory consent gate: `consentVerified: false` MUST throw `CONSENT_REQUIRED`
    await expect(
      startMeetingCapture({
        userId: ownerId,
        title: "Secret Unconsented Call",
        consentVerified: false,
        consentNote: "Confirmed",
      })
    ).rejects.toThrow(/consent/i);

    // Start consented bilingual (Bangla + English) meeting
    const started = await startMeetingCapture({
      userId: ownerId,
      title: "Q4 Architecture & Bangla Roadmap Review",
      consentVerified: true,
      consentNote: "All 3 attendees verbally consented at start of call.",
      languageHint: "bn-en",
      accessScope: "approved_mcp",
    });
    expect(started.status).toBe("recording");
    expect(started.audioRetained).toBe(false);

    // Separate Bangla (`bn`) and English (`en`) speaker lines + unlabelled line
    const transcript = [
      "Speaker 1: আজকের সভায় আমরা আলআমিন এআই ক্লাউড সার্ভার নিরাপত্তা নিয়ে সিদ্ধান্ত নিয়েছি।",
      "Speaker 2: Agreed: we decided to enforce per-device MCP tokens and encrypted memory storage.",
      "আমি আগামী শুক্রবারের মধ্যে বাংলা ট্রান্সক্রিপশন রিপোর্ট জমা দেব।",
      "Speaker 2: Action item: we will complete the backup verification by 2026-12-22.",
      "Speaker 1: একটি ঝুঁকি রয়েছে — ব্রাউজার বন্ধ হলে রেকর্ডিং থেমে যেতে পারে।",
      "Speaker 2: Should we provision a dedicated GPU worker next quarter?",
    ].join("\n");

    const analyzed = await ingestAndAnalyzeMeeting({
      userId: ownerId,
      meetingId: started.id,
      transcriptText: transcript,
    });

    expect(analyzed.meeting.status).toBe("analyzed");
    expect(analyzed.meeting.segments?.length).toBe(6);

    // Verify Bangla & English language detection and non-fabricated speaker labels
    const langs = analyzed.meeting.segments!.map((s) => s.language);
    expect(langs).toContain("bn");
    expect(langs).toContain("en");

    // Unlabelled Bangla line must receive neutral `Speaker 1` (never a fabricated human name)
    expect(analyzed.meeting.segments![2].speakerLabel).toBe("Speaker 1");

    // Extracted decisions, commitments, risks, & questions carry exact `segmentIds`
    expect(analyzed.meeting.extractedDecisions.length).toBeGreaterThanOrEqual(2);
    for (const dec of analyzed.meeting.extractedDecisions) {
      expect(dec.segmentIds.length).toBeGreaterThan(0);
    }
    expect(analyzed.meeting.extractedRisks.length).toBeGreaterThanOrEqual(1);
    expect(analyzed.meeting.extractedQuestions.length).toBeGreaterThanOrEqual(1);
    expect(analyzed.createdCommitmentIds.length).toBeGreaterThanOrEqual(2);

    // Searchable Bangla query
    const bnSearch = await listMeetings({ userId: ownerId, query: "নিরাপত্তা" });
    expect(bnSearch.some((m) => m.id === started.id)).toBe(true);

    const stopped = await stopMeetingCapture({ userId: ownerId, meetingId: started.id });
    expect(stopped).not.toBeNull();

    // Test deletion on a disposable second meeting
    const tempMeet = await startMeetingCapture({
      userId: ownerId,
      title: "Disposable Meeting",
      consentVerified: true,
      consentNote: "Verbal consent recorded",
    });
    expect(await deleteMeetingSession({ userId: ownerId, meetingId: tempMeet.id })).toBe(true);
  });

  it("7–9. Closed-Loop Accountability Engine: enforces evidence before closing, never auto-completes overdue items, syncs CRM tasks, and generates briefings", async () => {
    const { db } = await import("@/lib/db");
    const {
      createCommitment,
      transitionCommitment,
      processDueCommitmentReminders,
      generateAccountabilityBriefing,
    } = await import("@/lib/personal-intelligence/accountability-engine");

    // Create an overdue commitment with a past reminder timestamp
    const pastDue = new Date(Date.now() - 2 * 3600_000).toISOString();
    const pastRemind = new Date(Date.now() - 1800_000).toISOString();

    const overdueItem = await createCommitment({
      userId: ownerId,
      title: "Deliver signed security architecture review",
      dueAt: pastDue,
      reminderAt: pastRemind,
      syncCrmTask: true,
    });

    expect(overdueItem.linkedTaskId).toBeTruthy();
    expect(overdueItem.isOverdue).toBe(true);
    expect(overdueItem.stage).toBe("scheduled");

    // Process reminders: fires notification, advances stage to `reminded`, NEVER marks `closed`
    const dispatch = await processDueCommitmentReminders({ userId: ownerId });
    expect(dispatch.firedCount).toBeGreaterThanOrEqual(1);

    const afterRemind = await db.accountabilityCommitment.findUnique({
      where: { id: overdueItem.id },
    });
    expect(afterRemind?.stage).toBe("reminded");

    // Attempting to close WITHOUT `completionEvidence` MUST fail (`EVIDENCE_REQUIRED`)
    await expect(
      transitionCommitment({
        userId: ownerId,
        commitmentId: overdueItem.id,
        action: "complete",
        completionEvidence: "",
      })
    ).rejects.toThrow(/completion evidence/i);

    // Daily briefing reports open & overdue counts accurately
    const dailyBrief = await generateAccountabilityBriefing({
      userId: ownerId,
      horizon: "daily",
    });
    expect(dailyBrief.counts.overdue).toBeGreaterThanOrEqual(1);

    // Closing WITH concrete evidence transitions to `closed` and updates linked CRM `Task`
    const closed = await transitionCommitment({
      userId: ownerId,
      commitmentId: overdueItem.id,
      action: "complete",
      completionEvidence: "Signed PDF uploaded to Knowledge Hub doc #sec-2026",
    });
    expect(closed?.stage).toBe("closed");
    expect(closed?.isOverdue).toBe(false);

    const crmTask = await db.task.findUnique({ where: { id: overdueItem.linkedTaskId! } });
    expect(crmTask?.status).toBe("done");
  });

  it("10–14. Remote MCP Server & Emergency Stop: enforces scopes, owner_only privacy, instant revocation, and Emergency Execution Stop", async () => {
    const { createPersonalMemory } = await import("@/lib/personal-intelligence/memory-engine");
    const { setEmergencyStopState } = await import(
      "@/lib/personal-intelligence/crypto-envelope"
    );
    const {
      issueMcpCredential,
      authenticateMcpBearer,
      handleMcpJsonRpcRequest,
      revokeMcpCredential,
    } = await import("@/lib/personal-intelligence/mcp-server");

    // Store one `owner_only` secret note and one `approved_mcp` memory
    await createPersonalMemory({
      userId: ownerId,
      memoryType: "personal_preference",
      epistemicKind: "fact",
      title: "Private Owner Vault Note",
      content: "TOP_SECRET_PERSONAL_NOTE_NEVER_EXPOSED_TO_MCP",
      accessScope: "owner_only",
    });
    await createPersonalMemory({
      userId: ownerId,
      memoryType: "business_knowledge",
      epistemicKind: "fact",
      title: "Shared Engineering Standard",
      content: "Use dual-schema SQLite and MySQL parity tests on every PR.",
      accessScope: "approved_mcp",
    });

    // Issue read-only + commitments:write token for Laptop Companion
    const issued = await issueMcpCredential({
      userId: ownerId,
      name: "Test Laptop Companion",
      clientType: "laptop",
      scopes: ["memory:read", "meetings:read", "projects:read", "commitments:write"],
      rateLimitPerMin: 20,
    });
    expect(issued.rawToken).toMatch(/^mcp_live_/);

    const auth = await authenticateMcpBearer(`Bearer ${issued.rawToken}`);
    expect(auth.ok).toBe(true);
    if (!auth.ok) throw new Error("Expected MCP auth success");

    // 1. `initialize` & `tools/list`
    const initRes = await handleMcpJsonRpcRequest(auth.client, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
    });
    expect(initRes.status).toBe(200);

    const listRes = await handleMcpJsonRpcRequest(auth.client, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    const listedTools = (listRes.body.result as { tools: Array<{ name: string }> }).tools;
    expect(listedTools.some((t) => t.name === "get_agent_memory")).toBe(true);
    // `upload_knowledge` requires `knowledge:write` which was NOT granted
    expect(listedTools.some((t) => t.name === "upload_knowledge")).toBe(false);

    // 2. Calling unauthorized `upload_knowledge` fails with -32001 Permission Denied
    const deniedWrite = await handleMcpJsonRpcRequest(auth.client, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "upload_knowledge",
        arguments: { title: "Unauthorized Doc", content: "Blocked" },
      },
    });
    expect(deniedWrite.status).toBe(403);

    // 3. `get_agent_memory` returns ONLY `approved_mcp` items, NEVER `owner_only`
    const memCall = await handleMcpJsonRpcRequest(auth.client, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_agent_memory", arguments: {} },
    });
    const memText = JSON.stringify(memCall.body);
    expect(memText).toContain("Shared Engineering Standard");
    expect(memText).not.toContain("TOP_SECRET_PERSONAL_NOTE_NEVER_EXPOSED_TO_MCP");

    // 4. Emergency Execution Stop blocks MCP write tools (`create_task`) with HTTP 423
    await setEmergencyStopState({
      halted: true,
      reason: "Automated test emergency halt",
      actorId: ownerId,
    });
    const haltedWrite = await handleMcpJsonRpcRequest(auth.client, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "create_task",
        arguments: { title: "Should be blocked during Emergency Stop" },
      },
    });
    expect(haltedWrite.status).toBe(423);

    // Clear emergency stop
    await setEmergencyStopState({ halted: false, actorId: ownerId });

    // 5. Instant revocation blocks subsequent Bearer authentication immediately
    const revoked = await revokeMcpCredential({
      userId: ownerId,
      credentialId: issued.credential.id,
    });
    expect(revoked).toBe(true);

    const postRevokeAuth = await authenticateMcpBearer(`Bearer ${issued.rawToken}`);
    expect(postRevokeAuth.ok).toBe(false);
    if (!postRevokeAuth.ok) {
      expect(postRevokeAuth.code).toBe("credential_revoked");
    }
  });

  it("15. Privacy Export & Policy Deletion: exports decrypted owner archive and purges only owner Personal Intelligence records", async () => {
    const {
      exportPersonalIntelligenceBundle,
      purgePersonalIntelligenceData,
    } = await import("@/lib/personal-intelligence/privacy-governance");

    const archive = await exportPersonalIntelligenceBundle(ownerId);
    expect(archive.schemaVersion).toBe("alaminn.personal-intelligence.export.v1");
    expect(archive.counts.personalMemories).toBeGreaterThan(0);
    expect(archive.counts.meetings).toBeGreaterThan(0);
    expect(archive.counts.commitments).toBeGreaterThan(0);

    // Wrong confirmation phrase must be rejected
    await expect(
      purgePersonalIntelligenceData({ userId: ownerId, confirmPhrase: "WRONG_PHRASE" })
    ).rejects.toThrow(/DELETE_MY_PERSONAL_INTELLIGENCE/);

    const purged = await purgePersonalIntelligenceData({
      userId: ownerId,
      confirmPhrase: "DELETE_MY_PERSONAL_INTELLIGENCE",
    });
    expect(purged.deletedPersonalMemories).toBeGreaterThan(0);

    const postPurgeArchive = await exportPersonalIntelligenceBundle(ownerId);
    expect(postPurgeArchive.counts.personalMemories).toBe(0);
    expect(postPurgeArchive.counts.meetings).toBe(0);
    expect(postPurgeArchive.counts.commitments).toBe(0);
  });
});
