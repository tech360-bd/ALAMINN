/**
 * Phase 3 & Phase 4: MLX-Audio Local Apple Silicon Adapter & Inactive macOS Companion Bridge
 * ==========================================================================================
 * Upstream Reference Audited: `Neywa-Labs/mlx-audio` (`MIT` License, Python >= 3.11, `mlx >= 0.32.4`).
 *
 * Architectural & Security Truthfulness Rules:
 *  1. `mlx-audio` depends on Apple's `mlx` Metal framework and runs ONLY on macOS Apple Silicon
 *     (M1/M2/M3/M4 unified memory). It CANNOT be installed on Utho Linux x86_64 servers.
 *  2. Utho Linux cloud servers CANNOT directly reach `http://127.0.0.1:8000` on an owner's MacBook
 *     over the public internet without an authenticated outbound companion bridge. Never claim
 *     cloud-to-localhost reachability unless a paired companion heartbeat is actively verified.
 *  3. Upstream `mlx_audio/server.py` security audit findings mitigated by this adapter:
 *     - Upstream `SpeechRequest.ref_audio` probes `os.path.exists(payload.ref_audio)` on local disk
 *       without auth: ALAMINN's adapter STRICTLY FORBIDS `ref_audio` path passthrough.
 *     - Upstream `POST /v1/models` and `DELETE /v1/models` have no built-in auth: ALAMINN's
 *       companion allowlist blocks all model-download/deletion endpoints.
 *     - Zero local MacBook secrets or tokens are ever stored in ALAMINN's cloud provider vault.
 *  4. Inactive macOS Companion Bridge Design (Phase 4 — Designed & Testable, NOT Activated):
 *     - Explicit short-lived owner pairing code (`pair_<random>`, SHA-256 hashed, 10-min TTL).
 *     - Scoped, scrypt-hashed, revocable device bearer credential (`mac_comp_<random>`).
 *     - Strict operation allowlist (`health_ping`, `mlx_tts_speak`, `mlx_stt_transcribe`);
 *       arbitrary shell, filesystem, AppleScript, and desktop control are UNREPRESENTABLE and
 *       hard-rejected by both server governance (`CAGE`) and device-side policy validation.
 *     - Every companion dispatch is mediated by `evaluateAndMintExecutionSeal` +
 *       `consumeSingleUseExecutionSeal` (`trustBoundary = "companion_device"`), signed with
 *       ALAMINN's Ed25519 governance key, and verified against the device's Ed25519 response signature.
 *     - Instant revocation (`revokeCompanionDevice`) and Emergency Stop disconnect (`emergencyDisconnectAllCompanions`).
 */

import {
  createHash,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { isEmergencyStopActive } from "./crypto-envelope";
import {
  consumeSingleUseExecutionSeal,
  evaluateAndMintExecutionSeal,
  verifyStringEd25519,
} from "./cage-governance";

export const MLX_AUDIO_UPSTREAM_CONTRACT = {
  repository: "https://github.com/Neywa-Labs/mlx-audio",
  license: "MIT",
  platformRequirement: "macOS Apple Silicon (M1/M2/M3/M4 Metal unified memory; incompatible with Linux x86_64)",
  pythonRequirement: ">=3.11",
  mlxRequirement: ">=0.32.4",
  defaultLocalBind: "http://127.0.0.1:8000",
  endpoints: {
    health: "GET /",
    listModels: "GET /v1/models",
    ttsSpeech: "POST /v1/audio/speech",
    ttsVoices: "GET /v1/audio/voices?model=<repo>",
    sttTranscriptions: "POST /v1/audio/transcriptions",
    realtimeSttWs: "WS /v1/audio/transcriptions/realtime",
    realtimeOpenAiWs: "WS /v1/realtime",
  },
  recommendedBilingualModels: {
    ttsBanglaEnglishStreaming: {
      model: "maya-research/maya2-native",
      languages: ["bn", "en", "hi", "ta", "te", "ml", "mr", "gu", "kn", "or", "pa", "as"],
      sampleRateHz: 24_000,
      streamingSupported: true,
      defaultVoiceBnEn: "Ahana",
    },
    ttsBanglaIndicQuantized: {
      model: "mlx-community/svara-tts-v1-4bit",
      languages: ["bn", "en"],
      voices: ["Bengali (Male)", "Bengali (Female)", "English (Indian) (Male)", "English (Indian) (Female)"],
      sampleRateHz: 24_000,
      approxFootprintGb: 1.9,
      streamingSupported: false,
    },
    ttsMultilingualZeroShot: {
      model: "mlx-community/omnivoice-bf16",
      languages: ["bn", "en", "646+ languages"],
      streamingSupported: false,
    },
    sttBanglaEnglish: {
      model: "mlx-community/whisper-large-v3-turbo-asr-fp16",
      languages: ["bn", "en", "99+ languages"],
      wordTimestamps: true,
      streamingTransport: "application/x-ndjson | json | verbose_json | text",
    },
  },
  blockedUpstreamFeaturesForSecurity: [
    "SpeechRequest.ref_audio (blocks arbitrary local filesystem existence probing / voice-cloning without consent)",
    "POST /v1/models (blocks unauthenticated remote HuggingFace disk downloads)",
    "DELETE /v1/models (blocks unauthenticated model eviction)",
  ],
} as const;

export const COMPANION_ALLOWLISTED_OPERATIONS = [
  "health_ping",
  "mlx_tts_speak",
  "mlx_stt_transcribe",
] as const;

export type CompanionAllowedOperation = (typeof COMPANION_ALLOWLISTED_OPERATIONS)[number];

/** Operations that require explicit human owner confirmation even on a paired companion. */
export const COMPANION_SENSITIVE_OPERATIONS = new Set<string>([
  "mlx_voice_clone_enroll",
]);

/** Operations permanently banned on macOS companion devices (defense in depth). */
export const COMPANION_FORBIDDEN_OPERATIONS = new Set<string>([
  "shell_exec",
  "bash",
  "zsh",
  "osascript",
  "applescript",
  "fs_read",
  "fs_write",
  "fs_delete",
  "screen_capture",
  "accessibility_input",
  "model_install",
  "model_delete",
]);

const MlxTtsInputSchema = z
  .object({
    model: z
      .string()
      .min(3)
      .max(160)
      .default("maya-research/maya2-native"),
    input: z.string().trim().min(1).max(2_000),
    voice: z.string().min(1).max(80).default("Ahana"),
    lang_code: z.enum(["bn", "en", "hi"]).default("en"),
    speed: z.number().min(0.5).max(2.0).default(1.0),
    response_format: z.enum(["wav", "mp3", "flac", "pcm"]).default("wav"),
    stream: z.boolean().default(false),
    // Explicitly reject `ref_audio` if supplied by any caller
    ref_audio: z.undefined().optional(),
  })
  .strict();

export type SanitizedMlxTtsPayload = z.infer<typeof MlxTtsInputSchema>;

/** Validate & sanitize a TTS request for `mlx_audio.server` (`POST /v1/audio/speech`). */
export function buildSanitizedMlxSpeechRequest(raw: Record<string, unknown>): SanitizedMlxTtsPayload {
  if ("ref_audio" in raw && raw.ref_audio !== undefined && raw.ref_audio !== null) {
    throw Object.assign(
      new Error(
        "Security policy violation: `ref_audio` local filesystem references are blocked by ALAMINN's MLX-Audio adapter."
      ),
      { code: "MLX_REF_AUDIO_FORBIDDEN" }
    );
  }
  return MlxTtsInputSchema.parse(raw);
}

const COMPANION_SCRYPT_SALT = "alaminn.macos-companion.scrypt.v1";

export function hashCompanionSecret(rawToken: string): string {
  return scryptSync(rawToken, COMPANION_SCRYPT_SALT, 32, { N: 1024, r: 8, p: 1 }).toString("hex");
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Step 1 of explicit owner pairing (Design-Only / Inactive by default):
 * Mints a one-time, 10-minute pairing code (`pair_...`). Does NOT open any port or activate a daemon.
 */
export async function initiateCompanionPairing(input: {
  userId: string;
  deviceName: string;
  platform?: "macos_arm64" | "macos_x64";
  allowedOperations?: CompanionAllowedOperation[];
}) {
  const stop = await isEmergencyStopActive();
  if (stop.halted) {
    throw Object.assign(new Error("Cannot pair companion device while Emergency Stop is active."), {
      code: "EMERGENCY_STOP_ACTIVE",
    });
  }

  const ops = input.allowedOperations ?? [...COMPANION_ALLOWLISTED_OPERATIONS];
  for (const op of ops) {
    if (!COMPANION_ALLOWLISTED_OPERATIONS.includes(op)) {
      throw Object.assign(new Error(`Operation '${op}' is not in the strict companion allowlist.`), {
        code: "COMPANION_OP_FORBIDDEN",
      });
    }
  }

  const identity = await ensureCanonicalAgentIdentity();
  const oneTimePairingCode = `pair_${randomBytes(16).toString("hex")}`;
  const pairingCodeDigest = sha256Hex(oneTimePairingCode);
  const pairingExpiresAt = new Date(Date.now() + 10 * 60_000);

  const record = await db.companionDeviceCredential.create({
    data: {
      userId: input.userId,
      agentIdentityId: identity.id,
      deviceName: input.deviceName.trim().slice(0, 120),
      platform: input.platform ?? "macos_arm64",
      pairingCodeDigest,
      pairingExpiresAt,
      allowedOperations: JSON.stringify(ops),
      status: "pending_pairing",
    },
  });

  await db.auditLog
    .create({
      data: {
        actorId: input.userId,
        action: "companion.pairing.initiated",
        resource: "CompanionDeviceCredential",
        resourceId: record.id,
        meta: JSON.stringify({
          deviceName: record.deviceName,
          platform: record.platform,
          allowedOperations: ops,
        }),
      },
    })
    .catch(() => {});

  return {
    deviceId: record.id,
    deviceName: record.deviceName,
    oneTimePairingCode, // Shown once to human owner; never stored in plaintext
    pairingExpiresAt: pairingExpiresAt.toISOString(),
    status: record.status,
  };
}

/**
 * Step 2 of pairing: Companion exchanges the one-time pairing code + its Ed25519 public key
 * for a scoped, revocable bearer token (`mac_comp_...`). Remains `paired_inactive` until
 * explicitly enabled in a local test or future owner-authorized session.
 */
export async function completeCompanionPairing(input: {
  oneTimePairingCode: string;
  devicePublicKeyPem: string;
  activateForLocalTest?: boolean;
}) {
  const digest = sha256Hex(input.oneTimePairingCode.trim());
  const pending = await db.companionDeviceCredential.findUnique({
    where: { pairingCodeDigest: digest },
  });

  if (!pending || pending.status !== "pending_pairing" || !pending.pairingExpiresAt) {
    throw Object.assign(new Error("Invalid or already-used companion pairing code."), {
      code: "INVALID_PAIRING_CODE",
    });
  }

  if (pending.pairingExpiresAt.getTime() <= Date.now()) {
    await db.companionDeviceCredential.update({
      where: { id: pending.id },
      data: { status: "revoked", pairingCodeDigest: null },
    });
    throw Object.assign(new Error("Companion pairing code expired."), {
      code: "PAIRING_CODE_EXPIRED",
    });
  }

  if (!input.devicePublicKeyPem.includes("BEGIN PUBLIC KEY")) {
    throw Object.assign(new Error("Valid Ed25519 SPKI PUBLIC KEY PEM is required."), {
      code: "INVALID_DEVICE_PUBLIC_KEY",
    });
  }

  const rawDeviceToken = `mac_comp_${randomBytes(24).toString("hex")}`;
  const deviceTokenPrefix = rawDeviceToken.slice(0, 14);
  const deviceTokenHashed = hashCompanionSecret(rawDeviceToken);
  const nextStatus = input.activateForLocalTest ? "active" : "paired_inactive";

  const updated = await db.companionDeviceCredential.update({
    where: { id: pending.id },
    data: {
      pairingCodeDigest: null, // Single-use pairing code wiped immediately
      pairingExpiresAt: null,
      deviceTokenPrefix,
      deviceTokenHashed,
      devicePublicKeyPem: input.devicePublicKeyPem.trim(),
      status: nextStatus,
      lastHeartbeatAt: input.activateForLocalTest ? new Date() : null,
    },
  });

  return {
    deviceId: updated.id,
    rawDeviceToken, // Returned once to the local device; never stored in cloud provider vault
    deviceTokenPrefix,
    status: updated.status,
    allowedOperations: JSON.parse(updated.allowedOperations) as CompanionAllowedOperation[],
  };
}

/** Instant revocation of a paired companion device. */
export async function revokeCompanionDevice(input: {
  deviceId: string;
  actorUserId: string;
  reason?: string;
}) {
  const now = new Date();
  const res = await db.companionDeviceCredential.updateMany({
    where: { id: input.deviceId, userId: input.actorUserId },
    data: {
      status: "revoked",
      revokedAt: now,
      pairingCodeDigest: null,
    },
  });
  if (res.count === 0) {
    throw Object.assign(new Error("Companion device not found."), { code: "DEVICE_NOT_FOUND" });
  }
  await db.auditLog
    .create({
      data: {
        actorId: input.actorUserId,
        action: "companion.device.revoked",
        resource: "CompanionDeviceCredential",
        resourceId: input.deviceId,
        meta: JSON.stringify({ reason: input.reason ?? "Owner revoked device" }),
      },
    })
    .catch(() => {});
  return { deviceId: input.deviceId, status: "revoked", revokedAt: now.toISOString() };
}

/** Emergency disconnect across all active/paired companion devices for an owner. */
export async function emergencyDisconnectAllCompanions(actorUserId: string) {
  const res = await db.companionDeviceCredential.updateMany({
    where: {
      userId: actorUserId,
      status: { in: ["active", "paired_inactive", "pending_pairing"] },
    },
    data: { status: "disconnected", pairingCodeDigest: null },
  });
  return { disconnectedCount: res.count, disconnectedAt: new Date().toISOString() };
}

export interface SignedCompanionActionEnvelope {
  requestId: string;
  deviceId: string;
  operation: CompanionAllowedOperation;
  sanitizedPayload: Record<string, unknown>;
  governanceSealNonce: string;
  governanceKeyId: string;
  governanceReceiptHash: string;
  governanceSignatureBase64: string;
  issuedAt: string;
  expiresAt: string;
}

export interface CompanionDeviceSignedResponse {
  requestId: string;
  deviceId: string;
  status: "ok" | "denied";
  httpStatus: number;
  contentType: string;
  bodySummary: Record<string, unknown>;
  audioByteLength?: number;
  respondedAt: string;
  deviceSignatureBase64: string;
}

export type LocalCompanionTransportHandler = (
  envelope: SignedCompanionActionEnvelope
) => Promise<CompanionDeviceSignedResponse>;

/**
 * Mediates a companion request through ALAMINN's CAGE Governance Engine and dispatches ONLY
 * allowlisted operations (`health_ping` or `mlx_tts_speak` / `mlx_stt_transcribe`) over an
 * injected local test transport (never opening a public port or running arbitrary Mac commands).
 */
export async function dispatchAllowlistedCompanionAction(input: {
  userId: string;
  deviceId: string;
  rawDeviceToken: string;
  operation: string;
  payload: Record<string, unknown>;
  ownerApprovedByUserId?: string | null;
  timeoutMs?: number;
  transport: LocalCompanionTransportHandler;
}) {
  // 1. Hard-block permanently forbidden shell / filesystem / desktop operations
  if (COMPANION_FORBIDDEN_OPERATIONS.has(input.operation)) {
    const denied = await evaluateAndMintExecutionSeal({
      userId: input.userId,
      specialistId: "voice_interaction_agent",
      toolName: `companion:${input.operation}`,
      trustBoundary: "companion_device",
      args: input.payload,
      policyCheck: {
        permitted: false,
        policyCode: "COMPANION_BANNED_CAPABILITY",
        denyReason: `Operation '${input.operation}' (shell/FS/desktop control) is permanently forbidden on companion devices.`,
      },
    });
    throw Object.assign(new Error(denied.rationale), {
      code: "COMPANION_BANNED_CAPABILITY",
      receipt: denied.receipt,
    });
  }

  // 2. Authenticate scoped device token & check revocation / status
  const device = await db.companionDeviceCredential.findFirst({
    where: { id: input.deviceId, userId: input.userId },
  });
  if (!device || device.status === "revoked" || device.status === "disconnected") {
    throw Object.assign(
      new Error(`Companion device '${input.deviceId}' is missing, disconnected, or revoked.`),
      { code: "COMPANION_DEVICE_REVOKED_OR_INACTIVE" }
    );
  }
  if (device.status !== "active") {
    throw Object.assign(
      new Error(
        `Companion device '${device.deviceName}' is in '${device.status}' design-only state (not active).`
      ),
      { code: "COMPANION_NOT_ACTIVE" }
    );
  }

  const suppliedHash = hashCompanionSecret(input.rawDeviceToken);
  if (!device.deviceTokenHashed || suppliedHash !== device.deviceTokenHashed) {
    throw Object.assign(new Error("Invalid companion device bearer credential."), {
      code: "COMPANION_AUTH_FAILED",
    });
  }

  const deviceAllowlist = JSON.parse(device.allowedOperations || "[]") as string[];
  const isSensitive = COMPANION_SENSITIVE_OPERATIONS.has(input.operation);
  const isAllowlisted =
    (COMPANION_ALLOWLISTED_OPERATIONS as readonly string[]).includes(input.operation) &&
    deviceAllowlist.includes(input.operation);

  if (!isAllowlisted && !isSensitive) {
    const denied = await evaluateAndMintExecutionSeal({
      userId: input.userId,
      specialistId: "voice_interaction_agent",
      toolName: `companion:${input.operation}`,
      trustBoundary: "companion_device",
      args: input.payload,
      policyCheck: {
        permitted: false,
        policyCode: "COMPANION_OP_NOT_ALLOWLISTED",
        denyReason: `Operation '${input.operation}' is not permitted for device '${device.deviceName}'.`,
      },
    });
    throw Object.assign(new Error(denied.rationale), {
      code: "COMPANION_OP_NOT_ALLOWLISTED",
      receipt: denied.receipt,
    });
  }

  // 3. Sanitize payload per operation (enforces MLX `ref_audio` ban before signing)
  let sanitizedPayload: Record<string, unknown> = {};
  if (input.operation === "health_ping") {
    sanitizedPayload = { check: "mlx_audio_server_status" };
  } else if (input.operation === "mlx_tts_speak") {
    sanitizedPayload = buildSanitizedMlxSpeechRequest(input.payload);
  } else if (input.operation === "mlx_stt_transcribe") {
    sanitizedPayload = {
      model: String(input.payload.model ?? "mlx-community/whisper-large-v3-turbo-asr-fp16"),
      language: input.payload.language === "bn" ? "bn" : "en",
      response_format: "json",
    };
  } else {
    sanitizedPayload = { ...input.payload };
  }

  // 4. CAGE Governance Seal evaluation + single-use consumption
  const gov = await evaluateAndMintExecutionSeal({
    userId: input.userId,
    specialistId: "voice_interaction_agent",
    toolName: `companion:${input.operation}`,
    trustBoundary: "companion_device",
    args: sanitizedPayload,
    policyCheck: {
      permitted: true,
      requiresOwnerApproval: isSensitive,
      ownerApprovedByUserId: input.ownerApprovedByUserId ?? null,
    },
    budget: {
      scopeKey: `companion:${device.id}:${new Date().toISOString().slice(0, 13)}`,
      maxSteps: 50,
      maxTokens: 50_000,
      maxCostMicroUsd: 0,
    },
    sealTtlMs: Math.min(30_000, input.timeoutMs ?? 10_000),
  });

  if (gov.decision !== "ALLOW" || !gov.seal) {
    return {
      allowed: false as const,
      decision: gov.decision,
      policyCode: gov.policyCode,
      rationale: gov.rationale,
      receipt: gov.receipt,
    };
  }

  await consumeSingleUseExecutionSeal({
    seal: gov.seal,
    expectedSpecialistId: "voice_interaction_agent",
    expectedToolName: `companion:${input.operation}`,
    expectedTrustBoundary: "companion_device",
    actualArgs: sanitizedPayload,
  });

  const envelope: SignedCompanionActionEnvelope = {
    requestId: `creq_${randomBytes(10).toString("hex")}`,
    deviceId: device.id,
    operation: input.operation as CompanionAllowedOperation,
    sanitizedPayload,
    governanceSealNonce: gov.seal.nonce,
    governanceKeyId: gov.seal.keyId,
    governanceReceiptHash: gov.receipt.receiptHash,
    governanceSignatureBase64: gov.seal.signatureBase64,
    issuedAt: gov.seal.issuedAt,
    expiresAt: gov.seal.expiresAt,
  };

  // 5. Execute transport with strict timeout barrier
  const timeoutMs = Math.max(50, Math.min(15_000, input.timeoutMs ?? 5_000));
  const response = await Promise.race<CompanionDeviceSignedResponse>([
    input.transport(envelope),
    new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            Object.assign(
              new Error(`Companion device request timed out after ${timeoutMs}ms.`),
              { code: "COMPANION_TIMEOUT" }
            )
          ),
        timeoutMs
      )
    ),
  ]);

  // 6. Verify device-side Ed25519 signature over auditable response summary
  const canonicalResponsePayload = JSON.stringify([
    "alaminn.companion.response.v1",
    response.requestId,
    response.deviceId,
    response.status,
    response.httpStatus,
    response.contentType,
    response.bodySummary,
    response.audioByteLength ?? 0,
    response.respondedAt,
  ]);

  if (
    !device.devicePublicKeyPem ||
    response.requestId !== envelope.requestId ||
    !verifyStringEd25519(
      canonicalResponsePayload,
      response.deviceSignatureBase64,
      device.devicePublicKeyPem
    )
  ) {
    throw Object.assign(
      new Error("Companion response failed Ed25519 device signature verification."),
      { code: "INVALID_COMPANION_RESPONSE_SIGNATURE" }
    );
  }

  await db.companionDeviceCredential.update({
    where: { id: device.id },
    data: { lastHeartbeatAt: new Date() },
  });

  await db.auditLog
    .create({
      data: {
        actorId: input.userId,
        action: `companion.action.${input.operation}`,
        resource: "CompanionDeviceCredential",
        resourceId: device.id,
        meta: JSON.stringify({
          requestId: envelope.requestId,
          governanceReceiptId: gov.receipt.id,
          httpStatus: response.httpStatus,
          audioByteLength: response.audioByteLength ?? 0,
        }),
      },
    })
    .catch(() => {});

  return {
    allowed: true as const,
    decision: "ALLOW" as const,
    receipt: gov.receipt,
    envelope,
    response,
  };
}
