/**
 * ALAMINN Cybernetic Agent Governance Engine (Phase 1 — Clean TypeScript Implementation)
 * ======================================================================================
 * Architectural reference: Apache-2.0 `google/cybernetic-agent-governance-engine` concepts,
 * implemented natively in TypeScript inside ALAMINN's canonical `alaminn-agent` runtime
 * with zero Python runtime, zero second governance server, and zero external paid services.
 *
 * Core Invariants (enforced strictly in backend code — NEVER by LLM prompts or UI state):
 *  1. Cryptographic Execution Authorization Seals (Ed25519):
 *     - Every consequential tool execution requires a freshly minted, single-use Ed25519
 *       `GovernanceActionSeal` bound to `(nonce, keyId, specialistId, toolName, trustBoundary,
 *       argsDigest, budgetScopeKey, receiptId, issuedAt, expiresAt)`.
 *     - Private keys are generated via `node:crypto` (`ed25519`), encrypted at rest with
 *       ALAMINN's versioned AES-256-GCM envelope (`v2:`), and NEVER returned in any API,
 *       log, browser payload, or MCP response.
 *     - Supports zero-downtime key rotation (`active` -> `retired`, preserving public keys
 *       for historical receipt verification) and immediate compromise revocation (`revoked`),
 *       which instantaneously invalidates all unconsumed seals signed by that `keyId`.
 *  2. Single-Use Nonce & Replay Prevention:
 *     - Consuming a seal executes an atomic conditional SQL update (`WHERE nonce = ? AND status = 'issued'`).
 *     - Concurrent races (`Promise.all`) on the same seal permit AT MOST ONE execution;
 *       every competing or replayed call fails closed (`SEAL_ALREADY_CONSUMED`).
 *  3. Model-External Atomic Budget & Execution Barriers:
 *     - Step, token, and micro-USD cost ceilings live in `GovernanceBudgetBarrier` and are
 *       checked + incremented atomically outside model context. Models cannot pass flags to
 *       raise their budget, self-mint seals, or self-approve `REQUIRE_APPROVAL` gates.
 *  4. Append-Only SHA-256 Hash-Chained Signed Receipts (`ALLOW` | `DENY` | `DEFER` | `REQUIRE_APPROVAL`):
 *     - Every governance evaluation appends a monotonically sequenced `GovernanceReceiptRecord`
 *       chaining `prevReceiptHash` ("GENESIS" for sequence 1) -> `receiptHash` and signing
 *       `receiptHash` with Ed25519.
 *     - Exported receipts carry `publicKeyPem` snapshots (never private keys) so the standalone
 *       offline verifier (`verifyReceiptChainOffline` / `scripts/verify-governance-receipts.mjs`)
 *       verifies chain integrity and cryptographic signatures with zero database access.
 */

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  verify as cryptoVerify,
} from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import {
  decryptPersonalField,
  encryptPersonalField,
  isEmergencyStopActive,
} from "./crypto-envelope";

export type GovernanceDecision = "ALLOW" | "DENY" | "DEFER" | "REQUIRE_APPROVAL";

export type GovernanceTrustBoundary =
  | "public_visitor"
  | "private_owner"
  | "mcp_client"
  | "companion_device";

export interface ExecutionSealToken {
  sealId: string;
  nonce: string;
  keyId: string;
  agentIdentityId: string;
  specialistId: string;
  toolName: string;
  trustBoundary: GovernanceTrustBoundary;
  argsDigest: string;
  budgetScopeKey: string;
  receiptId: string;
  issuedAt: string;
  expiresAt: string;
  signatureBase64: string;
}

export interface PortableGovernanceReceipt {
  id: string;
  sequence: number;
  agentIdentityId: string;
  specialistId: string;
  toolName: string;
  trustBoundary: string;
  argsDigest: string;
  decision: GovernanceDecision;
  policyCode: string;
  rationale: string;
  budgetSnapshotJson: string;
  prevReceiptHash: string;
  receiptHash: string;
  keyId: string;
  publicKeyPem: string;
  signatureBase64: string;
  createdAt: string;
}

export interface OfflineChainVerificationResult {
  valid: boolean;
  totalReceipts: number;
  firstBrokenSequence: number | null;
  failureCode:
    | null
    | "NON_CONTIGUOUS_SEQUENCE"
    | "BROKEN_PREV_HASH_LINK"
    | "TAMPERED_RECEIPT_HASH"
    | "INVALID_ED25519_SIGNATURE"
    | "REVOKED_SIGNING_KEY";
  failureDetail: string | null;
}

// Secrets / PII redaction keys stripped before computing `argsDigest` or rationale strings
const SENSITIVE_ARG_KEYS = new Set([
  "password",
  "secret",
  "token",
  "rawtoken",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "authorization",
  "cookie",
  "seal",
  "selfapprove",
  "bypassgovernance",
]);

// Model-injected privilege escalation fields strictly forbidden in tool arguments
const FORBIDDEN_SELF_ESCALATION_KEYS = new Set([
  "__cage_self_approve",
  "__mint_seal",
  "bypassApproval",
  "overrideGovernance",
  "selfApproved",
  "forceAllow",
]);

function canonicalizeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) return val.map(canonicalizeValue);
  if (typeof val === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      if (SENSITIVE_ARG_KEYS.has(key.toLowerCase())) {
        sorted[key] = "[REDACTED]";
      } else {
        sorted[key] = canonicalizeValue((val as Record<string, unknown>)[key]);
      }
    }
    return sorted;
  }
  if (typeof val === "string" && val.length > 512) {
    return `${val.slice(0, 512)}...[len=${val.length}]`;
  }
  return val;
}

/** Deterministic, secret-redacted SHA-256 digest of tool arguments. */
export function computeCanonicalArgsDigest(args: Record<string, unknown>): string {
  const canonicalJson = JSON.stringify(canonicalizeValue(args ?? {}));
  return createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}

/** Canonical byte payload signed by Ed25519 for a single-use Execution Seal. */
export function buildCanonicalSealPayload(input: {
  nonce: string;
  keyId: string;
  agentIdentityId: string;
  specialistId: string;
  toolName: string;
  trustBoundary: string;
  argsDigest: string;
  budgetScopeKey: string;
  receiptId: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  return JSON.stringify([
    "alaminn.cage.seal.v1",
    input.nonce,
    input.keyId,
    input.agentIdentityId,
    input.specialistId,
    input.toolName,
    input.trustBoundary,
    input.argsDigest,
    input.budgetScopeKey,
    input.receiptId,
    input.issuedAt,
    input.expiresAt,
  ]);
}

/** Canonical SHA-256 hash chaining `prevReceiptHash` + immutable receipt fields. */
export function computeChainedReceiptHash(input: {
  sequence: number;
  prevReceiptHash: string;
  agentIdentityId: string;
  specialistId: string;
  toolName: string;
  trustBoundary: string;
  argsDigest: string;
  decision: string;
  policyCode: string;
  rationale: string;
  budgetSnapshotJson: string;
  keyId: string;
  createdAt: string;
}): string {
  const canonicalPayload = JSON.stringify([
    "alaminn.cage.receipt.v1",
    input.sequence,
    input.prevReceiptHash,
    input.agentIdentityId,
    input.specialistId,
    input.toolName,
    input.trustBoundary,
    input.argsDigest,
    input.decision,
    input.policyCode,
    input.rationale,
    input.budgetSnapshotJson,
    input.keyId,
    input.createdAt,
  ]);
  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

/** In-process mutex serializing hash-chain sequence allocation & atomic budget checks. */
let governanceChainLock: Promise<void> = Promise.resolve();

async function withGovernanceLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = governanceChainLock;
  let release!: () => void;
  governanceChainLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

interface InternalSigningKeyMaterial {
  id: string;
  keyId: string;
  publicKeyPem: string;
  privateKeyPem: string;
  status: string;
}

/**
 * Ensures an active Ed25519 governance signing key exists in the DB (encrypted at rest).
 * NEVER exposes `privateKeyPem` outside this module.
 */
async function getOrCreateActiveSigningKey(
  agentIdentityId: string
): Promise<InternalSigningKeyMaterial> {
  const existing = await db.governanceSigningKey.findFirst({
    where: { agentIdentityId, status: "active" },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    const decrypted = decryptPersonalField(existing.privateKeyEncrypted);
    if (!decrypted || decrypted === "[decryption_unavailable]") {
      throw Object.assign(
        new Error("Governance signing key decryption failed — failing closed."),
        { code: "GOVERNANCE_KEY_UNAVAILABLE" }
      );
    }
    return {
      id: existing.id,
      keyId: existing.keyId,
      publicKeyPem: existing.publicKeyPem,
      privateKeyPem: decrypted,
      status: existing.status,
    };
  }

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const keyId = `cage_ed25519_${randomBytes(8).toString("hex")}`;

  const created = await db.governanceSigningKey.create({
    data: {
      agentIdentityId,
      keyId,
      algorithm: "Ed25519",
      publicKeyPem,
      privateKeyEncrypted: encryptPersonalField(privateKeyPem),
      status: "active",
    },
  });

  return {
    id: created.id,
    keyId: created.keyId,
    publicKeyPem: created.publicKeyPem,
    privateKeyPem,
    status: created.status,
  };
}

/** Public-safe metadata for governance signing keys (strictly excludes `privateKeyEncrypted`). */
export async function listPublicGovernanceKeys() {
  const identity = await ensureCanonicalAgentIdentity();
  await getOrCreateActiveSigningKey(identity.id);
  return db.governanceSigningKey.findMany({
    where: { agentIdentityId: identity.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      keyId: true,
      algorithm: true,
      publicKeyPem: true,
      status: true,
      rotatedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });
}

/**
 * Rotate the active Ed25519 signing key:
 *  - Marks current `active` key(s) as `retired` (preserving public key for historical receipt verification).
 *  - Mints and encrypts a fresh `active` Ed25519 keypair.
 */
export async function rotateGovernanceSigningKey(actorId: string) {
  return withGovernanceLock(async () => {
    const identity = await ensureCanonicalAgentIdentity();
    const now = new Date();
    await db.governanceSigningKey.updateMany({
      where: { agentIdentityId: identity.id, status: "active" },
      data: { status: "retired", rotatedAt: now },
    });
    const fresh = await getOrCreateActiveSigningKey(identity.id);
    await db.auditLog
      .create({
        data: {
          actorId,
          action: "governance.key.rotate",
          resource: "GovernanceSigningKey",
          resourceId: fresh.keyId,
          meta: JSON.stringify({ algorithm: "Ed25519", newKeyId: fresh.keyId }),
        },
      })
      .catch(() => {});

    return {
      keyId: fresh.keyId,
      algorithm: "Ed25519",
      publicKeyPem: fresh.publicKeyPem,
      status: fresh.status,
      rotatedAt: now.toISOString(),
    };
  });
}

/**
 * Emergency-revoke a compromised or retired signing key:
 *  - Marks the key `revoked` and immediately revokes all unconsumed `GovernanceActionSeal`s signed by it.
 *  - Automatically provisions a new active key if the revoked key was active.
 */
export async function revokeGovernanceSigningKey(input: {
  keyId: string;
  actorId: string;
  reason?: string;
}) {
  return withGovernanceLock(async () => {
    const identity = await ensureCanonicalAgentIdentity();
    const now = new Date();
    const updated = await db.governanceSigningKey.updateMany({
      where: { keyId: input.keyId, agentIdentityId: identity.id },
      data: { status: "revoked", revokedAt: now },
    });
    if (updated.count === 0) {
      throw Object.assign(new Error(`Signing key '${input.keyId}' not found.`), {
        code: "KEY_NOT_FOUND",
      });
    }
    const revokedSeals = await db.governanceActionSeal.updateMany({
      where: { keyId: input.keyId, status: "issued" },
      data: { status: "revoked" },
    });
    const replacement = await getOrCreateActiveSigningKey(identity.id);
    await db.auditLog
      .create({
        data: {
          actorId: input.actorId,
          action: "governance.key.revoke",
          resource: "GovernanceSigningKey",
          resourceId: input.keyId,
          meta: JSON.stringify({
            revokedKeyId: input.keyId,
            revokedPendingSeals: revokedSeals.count,
            replacementKeyId: replacement.keyId,
            reason: input.reason ?? "Operator key revocation",
          }),
        },
      })
      .catch(() => {});

    return {
      revokedKeyId: input.keyId,
      revokedPendingSeals: revokedSeals.count,
      activeKeyId: replacement.keyId,
      revokedAt: now.toISOString(),
    };
  });
}

function signStringEd25519(payload: string, privateKeyPem: string): string {
  const privKey = createPrivateKey(privateKeyPem);
  return cryptoSign(null, Buffer.from(payload, "utf8"), privKey).toString("base64");
}

export function verifyStringEd25519(
  payload: string,
  signatureBase64: string,
  publicKeyPem: string
): boolean {
  try {
    const pubKey = createPublicKey(publicKeyPem);
    return cryptoVerify(
      null,
      Buffer.from(payload, "utf8"),
      pubKey,
      Buffer.from(signatureBase64, "base64")
    );
  } catch {
    return false;
  }
}

export interface GovernanceEvaluationRequest {
  userId: string | null;
  specialistId: string;
  toolName: string;
  trustBoundary: GovernanceTrustBoundary;
  args: Record<string, unknown>;
  /** Model-external policy classification supplied by orchestrator / MCP / companion bridge */
  policyCheck?: {
    permitted: boolean;
    denyReason?: string;
    policyCode?: string;
    requiresOwnerApproval?: boolean;
    ownerApprovedByUserId?: string | null;
    deferReason?: string;
  };
  budget?: {
    scopeKey: string;
    maxSteps?: number;
    maxTokens?: number;
    maxCostMicroUsd?: number;
    stepCost?: number;
    estimatedTokens?: number;
    estimatedCostMicroUsd?: number;
    windowMs?: number;
  };
  sealTtlMs?: number;
}

export interface GovernanceEvaluationOutcome {
  decision: GovernanceDecision;
  policyCode: string;
  rationale: string;
  receipt: PortableGovernanceReceipt;
  seal: ExecutionSealToken | null;
}

/**
 * Evaluate policy, Emergency Stop, self-approval guards, and model-external atomic budget barriers.
 * Always writes a SHA-256 hash-chained, Ed25519-signed receipt (`ALLOW` | `DENY` | `DEFER` | `REQUIRE_APPROVAL`).
 * Mints a single-use `ExecutionSealToken` ONLY when `decision === "ALLOW"`.
 */
export async function evaluateAndMintExecutionSeal(
  req: GovernanceEvaluationRequest
): Promise<GovernanceEvaluationOutcome> {
  return withGovernanceLock(async () => {
    const identity = await ensureCanonicalAgentIdentity();
    const signingKey = await getOrCreateActiveSigningKey(identity.id);
    const argsDigest = computeCanonicalArgsDigest(req.args ?? {});
    const budgetScopeKey =
      req.budget?.scopeKey ||
      `${req.trustBoundary}:${req.userId ?? "anon"}:${new Date().toISOString().slice(0, 10)}`;

    let decision: GovernanceDecision = "ALLOW";
    let policyCode = "POLICY_ALLOW";
    let rationale = `Authorized '${req.toolName}' for '${req.specialistId}' under '${req.trustBoundary}'.`;

    // 1. Block model self-escalation / self-approval injection in arguments
    const injectedKey = Object.keys(req.args ?? {}).find((k) =>
      FORBIDDEN_SELF_ESCALATION_KEYS.has(k)
    );
    if (injectedKey) {
      decision = "DENY";
      policyCode = "SELF_ESCALATION_ATTEMPT";
      rationale = `Blocked forbidden governance self-escalation field '${injectedKey}' in tool arguments.`;
    }

    // 2. Global Emergency Stop barrier. No trust boundary can bypass a
    // operator-engaged stop, including read-only/public agent execution.
    if (decision === "ALLOW") {
      const stopState = await isEmergencyStopActive();
      if (stopState.halted) {
        decision = "DENY";
        policyCode = "EMERGENCY_STOP_ACTIVE";
        rationale = `Halted by operator Emergency Execution Stop: ${stopState.reason ?? "engaged"}.`;
      }
    }

    // 3. Specialist / MCP / Companion policy check
    if (decision === "ALLOW" && req.policyCheck) {
      if (!req.policyCheck.permitted) {
        decision = "DENY";
        policyCode = req.policyCheck.policyCode ?? "SCOPE_FORBIDDEN";
        rationale =
          req.policyCheck.denyReason ??
          `Tool '${req.toolName}' is forbidden for '${req.specialistId}' in '${req.trustBoundary}'.`;
      } else if (req.policyCheck.deferReason) {
        decision = "DEFER";
        policyCode = req.policyCheck.policyCode ?? "POLICY_DEFERRED";
        rationale = req.policyCheck.deferReason;
      } else if (req.policyCheck.requiresOwnerApproval) {
        // An agent cannot approve its own action: requires a verified human `ownerApprovedByUserId`
        // distinct from synthetic agent slugs (`alaminn-agent`, `agent:*`, `mcp:*`)
        const approver = req.policyCheck.ownerApprovedByUserId?.trim() ?? "";
        const isSyntheticSelfApprover =
          !approver ||
          approver === identity.id ||
          approver === "alaminn-agent" ||
          approver.startsWith("agent:") ||
          approver.startsWith("specialist:") ||
          approver.startsWith("mcp:") ||
          approver.startsWith("a2a:") ||
          approver.startsWith("companion:") ||
          approver.startsWith("agentos:");

        if (isSyntheticSelfApprover) {
          decision = req.policyCheck.ownerApprovedByUserId
            ? "DENY"
            : "REQUIRE_APPROVAL";
          policyCode = req.policyCheck.ownerApprovedByUserId
            ? "SELF_APPROVAL_FORBIDDEN"
            : "OWNER_APPROVAL_REQUIRED";
          rationale = req.policyCheck.ownerApprovedByUserId
            ? `Synthetic agent identity '${approver}' is forbidden from approving '${req.toolName}'.`
            : `Consequential tool '${req.toolName}' requires explicit human owner approval before seal issuance.`;
        } else {
          // A string is not proof of a human approval. Verify the approver is
          // an active owner-level account before minting an approval seal.
          const approverRecord = await db.user.findFirst({
            where: {
              id: approver,
              status: "active",
              role: { in: ["OWNER", "SUPER_ADMIN"] },
            },
            select: { id: true },
          });
          if (!approverRecord) {
            decision = "DENY";
            policyCode = "OWNER_APPROVER_UNVERIFIED";
            rationale = `Approver '${approver}' is not an active owner-level human account.`;
          } else {
            policyCode = "OWNER_APPROVED_ALLOW";
            rationale = `Human owner '${approver}' explicitly approved '${req.toolName}'.`;
          }
        }
      }
    }

    // 4. Model-external atomic arithmetic budget barrier (checked + reserved only if still ALLOW)
    let budgetSnapshot: Record<string, unknown> = { scopeKey: budgetScopeKey };
    if (decision === "ALLOW") {
      const now = new Date();
      const stepCost = Math.max(1, req.budget?.stepCost ?? 1);
      const tokenCost = Math.max(0, req.budget?.estimatedTokens ?? 100);
      const microUsdCost = Math.max(0, req.budget?.estimatedCostMicroUsd ?? 0);
      const maxSteps = Math.max(1, req.budget?.maxSteps ?? 25);
      const maxTokens = Math.max(64, req.budget?.maxTokens ?? 32_000);
      const maxCostMicroUsd = Math.max(0, req.budget?.maxCostMicroUsd ?? 0);
      const windowEndsAt = new Date(now.getTime() + (req.budget?.windowMs ?? 3_600_000));

      let barrier = await db.governanceBudgetBarrier.findUnique({
        where: { scopeKey: budgetScopeKey },
      });

      if (!barrier) {
        barrier = await db.governanceBudgetBarrier.create({
          data: {
            scopeKey: budgetScopeKey,
            agentIdentityId: identity.id,
            maxSteps,
            usedSteps: 0,
            maxTokens,
            usedTokens: 0,
            maxCostMicroUsd,
            usedCostMicroUsd: 0,
            windowEndsAt,
          },
        });
      } else if (barrier.windowEndsAt.getTime() <= now.getTime()) {
        barrier = await db.governanceBudgetBarrier.update({
          where: { id: barrier.id },
          data: {
            usedSteps: 0,
            usedTokens: 0,
            usedCostMicroUsd: 0,
            maxSteps,
            maxTokens,
            maxCostMicroUsd,
            windowEndsAt,
          },
        });
      }

      if (barrier.usedSteps + stepCost > barrier.maxSteps) {
        decision = "DENY";
        policyCode = "BUDGET_STEPS_EXCEEDED";
        rationale = `Atomic step barrier exceeded on '${budgetScopeKey}' (${barrier.usedSteps + stepCost} > ${barrier.maxSteps}).`;
      } else if (barrier.usedTokens + tokenCost > barrier.maxTokens) {
        decision = "DENY";
        policyCode = "BUDGET_TOKENS_EXCEEDED";
        rationale = `Atomic token barrier exceeded on '${budgetScopeKey}' (${barrier.usedTokens + tokenCost} > ${barrier.maxTokens}).`;
      } else if (barrier.usedCostMicroUsd + microUsdCost > barrier.maxCostMicroUsd) {
        decision = "DENY";
        policyCode = "BUDGET_COST_EXCEEDED";
        rationale = `Atomic cost barrier exceeded on '${budgetScopeKey}' (${barrier.usedCostMicroUsd + microUsdCost} > ${barrier.maxCostMicroUsd} micro-USD; paid spend blocked).`;
      } else {
        barrier = await db.governanceBudgetBarrier.update({
          where: { id: barrier.id },
          data: {
            usedSteps: { increment: stepCost },
            usedTokens: { increment: tokenCost },
            usedCostMicroUsd: { increment: microUsdCost },
          },
        });
      }

      budgetSnapshot = {
        scopeKey: barrier.scopeKey,
        usedSteps: barrier.usedSteps,
        maxSteps: barrier.maxSteps,
        usedTokens: barrier.usedTokens,
        maxTokens: barrier.maxTokens,
        usedCostMicroUsd: barrier.usedCostMicroUsd,
        maxCostMicroUsd: barrier.maxCostMicroUsd,
      };
    }

    // 5. Append monotonically sequenced SHA-256 hash-chained receipt signed by Ed25519
    const previousReceipt = await db.governanceReceiptRecord.findFirst({
      orderBy: { sequence: "desc" },
    });
    const nextSequence = (previousReceipt?.sequence ?? 0) + 1;
    const prevReceiptHash = previousReceipt?.receiptHash ?? "GENESIS";
    const createdAtDate = new Date();
    const createdAtIso = createdAtDate.toISOString();
    const budgetSnapshotJson = JSON.stringify(budgetSnapshot);

    const receiptHash = computeChainedReceiptHash({
      sequence: nextSequence,
      prevReceiptHash,
      agentIdentityId: identity.id,
      specialistId: req.specialistId,
      toolName: req.toolName,
      trustBoundary: req.trustBoundary,
      argsDigest,
      decision,
      policyCode,
      rationale,
      budgetSnapshotJson,
      keyId: signingKey.keyId,
      createdAt: createdAtIso,
    });

    const receiptSignatureBase64 = signStringEd25519(receiptHash, signingKey.privateKeyPem);

    const savedReceipt = await db.governanceReceiptRecord.create({
      data: {
        sequence: nextSequence,
        agentIdentityId: identity.id,
        userId: req.userId,
        specialistId: req.specialistId,
        toolName: req.toolName,
        trustBoundary: req.trustBoundary,
        argsDigest,
        decision,
        policyCode,
        rationale,
        budgetSnapshotJson,
        prevReceiptHash,
        receiptHash,
        keyId: signingKey.keyId,
        publicKeyPem: signingKey.publicKeyPem,
        signatureBase64: receiptSignatureBase64,
        createdAt: createdAtDate,
      },
    });

    // Mirror non-secret governance decision into ALAMINN's canonical `AuditLog`
    await db.auditLog
      .create({
        data: {
          actorId: req.userId,
          action: `governance.decision.${decision.toLowerCase()}`,
          resource: "GovernanceReceiptRecord",
          resourceId: savedReceipt.id,
          meta: JSON.stringify({
            sequence: nextSequence,
            specialistId: req.specialistId,
            toolName: req.toolName,
            trustBoundary: req.trustBoundary,
            policyCode,
            receiptHash: receiptHash.slice(0, 24),
          }),
        },
      })
      .catch(() => {});

    const portableReceipt: PortableGovernanceReceipt = {
      id: savedReceipt.id,
      sequence: savedReceipt.sequence,
      agentIdentityId: savedReceipt.agentIdentityId,
      specialistId: savedReceipt.specialistId,
      toolName: savedReceipt.toolName,
      trustBoundary: savedReceipt.trustBoundary,
      argsDigest: savedReceipt.argsDigest,
      decision,
      policyCode: savedReceipt.policyCode,
      rationale: savedReceipt.rationale,
      budgetSnapshotJson: savedReceipt.budgetSnapshotJson,
      prevReceiptHash: savedReceipt.prevReceiptHash,
      receiptHash: savedReceipt.receiptHash,
      keyId: savedReceipt.keyId,
      publicKeyPem: savedReceipt.publicKeyPem,
      signatureBase64: savedReceipt.signatureBase64,
      createdAt: createdAtIso,
    };

    if (decision !== "ALLOW") {
      return {
        decision,
        policyCode,
        rationale,
        receipt: portableReceipt,
        seal: null,
      };
    }

    // 6. Mint single-use Ed25519 Execution Authorization Seal
    const nonce = `seal_${randomBytes(18).toString("hex")}`;
    const issuedAtDate = new Date();
    const expiresAtDate = new Date(
      issuedAtDate.getTime() + Math.max(50, Math.min(300_000, req.sealTtlMs ?? 60_000))
    );
    const issuedAt = issuedAtDate.toISOString();
    const expiresAt = expiresAtDate.toISOString();

    const sealPayload = buildCanonicalSealPayload({
      nonce,
      keyId: signingKey.keyId,
      agentIdentityId: identity.id,
      specialistId: req.specialistId,
      toolName: req.toolName,
      trustBoundary: req.trustBoundary,
      argsDigest,
      budgetScopeKey,
      receiptId: savedReceipt.id,
      issuedAt,
      expiresAt,
    });
    const sealSignatureBase64 = signStringEd25519(sealPayload, signingKey.privateKeyPem);

    const savedSeal = await db.governanceActionSeal.create({
      data: {
        nonce,
        agentIdentityId: identity.id,
        keyId: signingKey.keyId,
        specialistId: req.specialistId,
        toolName: req.toolName,
        trustBoundary: req.trustBoundary,
        argsDigest,
        budgetScopeKey,
        receiptId: savedReceipt.id,
        signatureBase64: sealSignatureBase64,
        status: "issued",
        issuedAt: issuedAtDate,
        expiresAt: expiresAtDate,
      },
    });

    return {
      decision: "ALLOW",
      policyCode,
      rationale,
      receipt: portableReceipt,
      seal: {
        sealId: savedSeal.id,
        nonce: savedSeal.nonce,
        keyId: savedSeal.keyId,
        agentIdentityId: savedSeal.agentIdentityId,
        specialistId: savedSeal.specialistId,
        toolName: savedSeal.toolName,
        trustBoundary: req.trustBoundary,
        argsDigest,
        budgetScopeKey,
        receiptId: savedReceipt.id,
        issuedAt,
        expiresAt,
        signatureBase64: sealSignatureBase64,
      },
    };
  });
}

/**
 * Verify and atomically consume a single-use `ExecutionSealToken` right before the underlying
 * tool function executes.
 *
 * Fails closed (`throw Error` with deterministic `.code`) on:
 *  - Missing / malformed seal (`MISSING_EXECUTION_SEAL`)
 *  - Active Emergency Stop (`EMERGENCY_STOP_ACTIVE`)
 *  - Revoked or unknown signing key (`REVOKED_OR_UNKNOWN_SIGNING_KEY`)
 *  - Argument / tool / specialist / boundary tampering (`SEAL_PAYLOAD_TAMPERED`)
 *  - Invalid Ed25519 signature (`INVALID_SEAL_SIGNATURE`)
 *  - Expired seal TTL (`SEAL_EXPIRED`)
 *  - Replay or concurrent race loss (`SEAL_ALREADY_CONSUMED`)
 */
export async function consumeSingleUseExecutionSeal(input: {
  seal: ExecutionSealToken | null | undefined;
  expectedSpecialistId: string;
  expectedToolName: string;
  expectedTrustBoundary: GovernanceTrustBoundary;
  actualArgs: Record<string, unknown>;
}): Promise<{ consumedNonce: string; receiptId: string; keyId: string }> {
  const seal = input.seal;
  if (!seal || !seal.nonce || !seal.signatureBase64 || !seal.keyId) {
    throw Object.assign(
      new Error("Execution blocked: valid CAGE cryptographic seal is required."),
      { code: "MISSING_EXECUTION_SEAL" }
    );
  }

  // Re-check Emergency Stop immediately prior to every side effect. Public
  // visitors are not an exception: a previously minted seal must not bypass a
  // stop engaged after seal issuance.
  const liveStop = await isEmergencyStopActive();
  if (liveStop.halted) {
    throw Object.assign(
      new Error(
        `Execution halted before seal consumption by Emergency Stop: ${liveStop.reason ?? "engaged"}`
      ),
      { code: "EMERGENCY_STOP_ACTIVE" }
    );
  }

  // Verify argument / target binding BEFORE signature verification
  const actualArgsDigest = computeCanonicalArgsDigest(input.actualArgs ?? {});
  if (
    seal.specialistId !== input.expectedSpecialistId ||
    seal.toolName !== input.expectedToolName ||
    seal.trustBoundary !== input.expectedTrustBoundary ||
    seal.argsDigest !== actualArgsDigest
  ) {
    throw Object.assign(
      new Error(
        "Execution blocked: tool arguments, specialist, or trust boundary do not match the signed execution seal."
      ),
      { code: "SEAL_PAYLOAD_TAMPERED" }
    );
  }

  // Check signing key liveness (`revoked` keys fail closed immediately; `retired` keys stay valid until seal expiry)
  const keyRecord = await db.governanceSigningKey.findUnique({
    where: { keyId: seal.keyId },
    select: { keyId: true, publicKeyPem: true, status: true },
  });
  if (!keyRecord || keyRecord.status === "revoked") {
    throw Object.assign(
      new Error(`Execution blocked: signing key '${seal.keyId}' is missing or revoked.`),
      { code: "REVOKED_OR_UNKNOWN_SIGNING_KEY" }
    );
  }

  // Cryptographically verify Ed25519 signature over canonical seal payload
  const canonicalPayload = buildCanonicalSealPayload({
    nonce: seal.nonce,
    keyId: seal.keyId,
    agentIdentityId: seal.agentIdentityId,
    specialistId: seal.specialistId,
    toolName: seal.toolName,
    trustBoundary: seal.trustBoundary,
    argsDigest: seal.argsDigest,
    budgetScopeKey: seal.budgetScopeKey,
    receiptId: seal.receiptId,
    issuedAt: seal.issuedAt,
    expiresAt: seal.expiresAt,
  });

  if (!verifyStringEd25519(canonicalPayload, seal.signatureBase64, keyRecord.publicKeyPem)) {
    throw Object.assign(
      new Error("Execution blocked: Ed25519 cryptographic signature verification failed."),
      { code: "INVALID_SEAL_SIGNATURE" }
    );
  }

  const now = new Date();
  if (new Date(seal.expiresAt).getTime() <= now.getTime()) {
    await db.governanceActionSeal
      .updateMany({
        where: { nonce: seal.nonce, status: "issued" },
        data: { status: "expired" },
      })
      .catch(() => {});
    throw Object.assign(
      new Error(`Execution blocked: seal '${seal.nonce}' expired at ${seal.expiresAt}.`),
      { code: "SEAL_EXPIRED" }
    );
  }

  // Atomic single-use CAS transition: `status = 'issued'` -> `'consumed'`
  // Under concurrent `Promise.all` races, SQLite/MariaDB row locking ensures `count === 1` for
  // exactly ONE caller and `count === 0` for all concurrent/replayed callers.
  const atomicClaim = await db.governanceActionSeal.updateMany({
    where: {
      nonce: seal.nonce,
      keyId: seal.keyId,
      specialistId: input.expectedSpecialistId,
      toolName: input.expectedToolName,
      argsDigest: actualArgsDigest,
      status: "issued",
      expiresAt: { gt: now },
    },
    data: {
      status: "consumed",
      consumedAt: now,
    },
  });

  if (atomicClaim.count !== 1) {
    throw Object.assign(
      new Error(
        `Execution blocked: single-use seal '${seal.nonce}' was already consumed, revoked, or forged.`
      ),
      { code: "SEAL_ALREADY_CONSUMED" }
    );
  }

  return {
    consumedNonce: seal.nonce,
    receiptId: seal.receiptId,
    keyId: seal.keyId,
  };
}

/**
 * Convenience mediated wrapper: evaluates governance policy, mints an execution seal if `ALLOW`,
 * atomically consumes the single-use seal, and runs `fn` only after cryptographic verification.
 */
export async function executeWithGovernanceGate<T>(
  req: GovernanceEvaluationRequest,
  fn: (ctx: { receipt: PortableGovernanceReceipt; consumedNonce: string }) => Promise<T>
): Promise<
  | { allowed: true; result: T; receipt: PortableGovernanceReceipt }
  | {
      allowed: false;
      decision: Exclude<GovernanceDecision, "ALLOW">;
      policyCode: string;
      rationale: string;
      receipt: PortableGovernanceReceipt;
    }
> {
  const outcome = await evaluateAndMintExecutionSeal(req);
  if (outcome.decision !== "ALLOW" || !outcome.seal) {
    return {
      allowed: false,
      decision: outcome.decision as Exclude<GovernanceDecision, "ALLOW">,
      policyCode: outcome.policyCode,
      rationale: outcome.rationale,
      receipt: outcome.receipt,
    };
  }

  const consumed = await consumeSingleUseExecutionSeal({
    seal: outcome.seal,
    expectedSpecialistId: req.specialistId,
    expectedToolName: req.toolName,
    expectedTrustBoundary: req.trustBoundary,
    actualArgs: req.args,
  });

  const result = await fn({
    receipt: outcome.receipt,
    consumedNonce: consumed.consumedNonce,
  });

  return {
    allowed: true,
    result,
    receipt: outcome.receipt,
  };
}

/** Export portable receipts (containing ONLY public keys and redacted digests) for offline audit. */
export async function exportGovernanceReceiptBundle(
  limit = 500,
  options?: { userId?: string }
) {
  const [receipts, keys] = await Promise.all([
    db.governanceReceiptRecord.findMany({
      ...(options?.userId ? { where: { userId: options.userId } } : {}),
      orderBy: { sequence: "asc" },
      take: Math.min(5_000, Math.max(1, limit)),
    }),
    listPublicGovernanceKeys(),
  ]);

  const portableReceipts: PortableGovernanceReceipt[] = receipts.map((r) => ({
    id: r.id,
    sequence: r.sequence,
    agentIdentityId: r.agentIdentityId,
    specialistId: r.specialistId,
    toolName: r.toolName,
    trustBoundary: r.trustBoundary,
    argsDigest: r.argsDigest,
    decision: r.decision as GovernanceDecision,
    policyCode: r.policyCode,
    rationale: r.rationale,
    budgetSnapshotJson: r.budgetSnapshotJson,
    prevReceiptHash: r.prevReceiptHash,
    receiptHash: r.receiptHash,
    keyId: r.keyId,
    publicKeyPem: r.publicKeyPem,
    signatureBase64: r.signatureBase64,
    createdAt: r.createdAt.toISOString(),
  }));

  return {
    schemaVersion: "alaminn.cage.receipt-bundle.v1",
    exportedAt: new Date().toISOString(),
    publicKeys: keys.map((k) => ({
      keyId: k.keyId,
      algorithm: k.algorithm,
      publicKeyPem: k.publicKeyPem,
      status: k.status,
      revokedAt: k.revokedAt ? k.revokedAt.toISOString() : null,
    })),
    receipts: portableReceipts,
  };
}

/**
 * Pure, zero-database standalone verifier for SHA-256 hash-chained Ed25519 receipts.
 * Detects sequence gaps, broken `prevReceiptHash` links, mutated fields, forged signatures,
 * and optionally rejects receipts signed by revoked keys after their revocation timestamp.
 */
export function verifyReceiptChainOffline(
  receipts: readonly PortableGovernanceReceipt[],
  trustedKeys?: ReadonlyArray<{
    keyId: string;
    publicKeyPem: string;
    status?: string;
    revokedAt?: string | null;
  }>
): OfflineChainVerificationResult {
  if (receipts.length === 0) {
    return {
      valid: true,
      totalReceipts: 0,
      firstBrokenSequence: null,
      failureCode: null,
      failureDetail: null,
    };
  }

  const keyMap = new Map(
    (trustedKeys ?? []).map((k) => [k.keyId, k])
  );

  let expectedPrevHash = receipts[0].sequence === 1 ? "GENESIS" : receipts[0].prevReceiptHash;
  let expectedSequence = receipts[0].sequence;

  for (const r of receipts) {
    if (r.sequence !== expectedSequence) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "NON_CONTIGUOUS_SEQUENCE",
        failureDetail: `Expected sequence ${expectedSequence} but found ${r.sequence}.`,
      };
    }

    if (r.prevReceiptHash !== expectedPrevHash) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "BROKEN_PREV_HASH_LINK",
        failureDetail: `Receipt #${r.sequence} prevReceiptHash '${r.prevReceiptHash}' does not match prior receiptHash '${expectedPrevHash}'.`,
      };
    }

    const recomputedHash = computeChainedReceiptHash({
      sequence: r.sequence,
      prevReceiptHash: r.prevReceiptHash,
      agentIdentityId: r.agentIdentityId,
      specialistId: r.specialistId,
      toolName: r.toolName,
      trustBoundary: r.trustBoundary,
      argsDigest: r.argsDigest,
      decision: r.decision,
      policyCode: r.policyCode,
      rationale: r.rationale,
      budgetSnapshotJson: r.budgetSnapshotJson,
      keyId: r.keyId,
      createdAt: r.createdAt,
    });

    if (recomputedHash !== r.receiptHash) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "TAMPERED_RECEIPT_HASH",
        failureDetail: `Receipt #${r.sequence} content was mutated after signing (recomputed SHA-256 != stored receiptHash).`,
      };
    }

    const pinnedKey = keyMap.get(r.keyId);
    if (trustedKeys && trustedKeys.length > 0 && !pinnedKey) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "INVALID_ED25519_SIGNATURE",
        failureDetail: `Receipt #${r.sequence} references untrusted keyId '${r.keyId}'.`,
      };
    }

    if (
      pinnedKey?.status === "revoked" &&
      pinnedKey.revokedAt &&
      new Date(r.createdAt).getTime() > new Date(pinnedKey.revokedAt).getTime()
    ) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "REVOKED_SIGNING_KEY",
        failureDetail: `Receipt #${r.sequence} was created at ${r.createdAt} after key '${r.keyId}' was revoked at ${pinnedKey.revokedAt}.`,
      };
    }

    const pubPem = pinnedKey ? pinnedKey.publicKeyPem : r.publicKeyPem;
    if (!verifyStringEd25519(r.receiptHash, r.signatureBase64, pubPem)) {
      return {
        valid: false,
        totalReceipts: receipts.length,
        firstBrokenSequence: r.sequence,
        failureCode: "INVALID_ED25519_SIGNATURE",
        failureDetail: `Receipt #${r.sequence} failed Ed25519 signature verification against key '${r.keyId}'.`,
      };
    }

    expectedPrevHash = r.receiptHash;
    expectedSequence += 1;
  }

  return {
    valid: true,
    totalReceipts: receipts.length,
    firstBrokenSequence: null,
    failureCode: null,
    failureDetail: null,
  };
}
