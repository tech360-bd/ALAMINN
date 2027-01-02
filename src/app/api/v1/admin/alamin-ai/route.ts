import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { resolveChatProvider } from "@/lib/ai/chat-providers";
import { ensureCanonicalAgentIdentity } from "@/lib/agent/identity";
import { runCanonicalAgentTurn } from "@/lib/agent/runtime";
import {
  buildAutonomousDeliverable,
  buildCircuitSchematic,
  computeGreatCircleRoute,
  detectCircuitFromPrompt,
  detectGeoRouteFromPrompt,
} from "@/lib/ai/alamin-ai-modules";
import {
  isEmergencyStopActive,
  setEmergencyStopState,
} from "@/lib/personal-intelligence/crypto-envelope";
import { listPersonalMemories } from "@/lib/personal-intelligence/memory-engine";
import {
  summarizePromptSafely,
  type SafeExecutionStep,
} from "@/lib/personal-intelligence/safe-timeline";
import { db } from "@/lib/db";
import {
  appendAiConversationMessage,
  aiConversationRequestHash,
  loadAiConversationContext,
  resolveAiConversation,
} from "@/lib/ai/conversation-persistence";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TurnBodySchema = z.object({
  message: z.string().trim().min(1).max(8_000),
  capability: z.enum(["general", "maya", "jara"]).default("jara"),
  preferredProvider: z.string().max(60).optional(),
  preferredModel: z.string().max(120).optional(),
  conversationId: z.string().trim().min(1).max(191).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  // Legacy browser history is accepted only for backwards compatibility and ignored.
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8_000),
      })
    )
    .max(12)
    .optional(),
});

const DeliverableSchema = z.object({
  action: z.literal("deliverable"),
  format: z.enum(["executive-report", "roadmap-csv", "slide-deck"]),
  topic: z.string().trim().min(1).max(240),
  contextNotes: z.string().max(2_000).optional(),
});

const EmergencyStopSchema = z.object({
  action: z.literal("emergency_stop"),
  halted: z.boolean(),
  reason: z.string().max(240).optional(),
});

/**
 * GET /api/v1/admin/alamin-ai
 * Returns current Emergency Execution Stop state and canonical identity status.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const [identity, emergencyStop] = await Promise.all([
    ensureCanonicalAgentIdentity(),
    isEmergencyStopActive(),
  ]);

  return ok({
    agentId: identity.id,
    agentName: identity.displayName,
    emergencyStop,
  });
}

/**
 * POST /api/v1/admin/alamin-ai
 *
 * Personal Intelligence Core Execution Endpoint:
 * - Enforces Emergency Execution Stop before any inference or tool call.
 * - Grounds turns in verified owner-scoped `PersonalMemoryItem` facts (completely
 *   independent of the chosen inference provider).
 * - Emits a Safe Agent Execution Timeline (NEVER exposes hidden `<think>` or
 *   `reasoning_content` tokens).
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`alamin-ai:${guard.session.userId}`, 30, 60_000);
  if (!rl.allowed) {
    return fail(
      `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.`,
      ["rate_limited"],
      429,
      { retryAfterSec: rl.retryAfterSec }
    );
  }

  const raw = await readJson<Record<string, unknown>>(req);
  if (!raw) return fail("Invalid JSON payload.", ["invalid_json"], 400);

  // Operator Emergency Execution Stop toggle (OWNER / SUPER_ADMIN only)
  if (raw.action === "emergency_stop") {
    if (!isPrivilegedRole(guard.session.role) || !hasPermission(guard.session.role, "security_settings.update")) {
      return fail(
        "Emergency execution stop requires OWNER or SUPER_ADMIN privileges (security_settings.update).",
        ["forbidden"],
        403
      );
    }
    const parsedStop = EmergencyStopSchema.safeParse(raw);
    if (!parsedStop.success) {
      return fail("Invalid emergency_stop payload.", ["invalid_payload"], 400);
    }
    const updatedStop = await setEmergencyStopState({
      halted: parsedStop.data.halted,
      reason: parsedStop.data.reason,
      actorId: guard.session.userId,
    });
    await writeAudit(
      guard.session,
      parsedStop.data.halted ? "alamin_ai.emergency_stop.engaged" : "alamin_ai.emergency_stop.cleared",
      "AlaminAiCore",
      "alaminn-agent",
      { reason: updatedStop.reason }
    );
    return ok({ emergencyStop: updatedStop }, "Emergency execution stop state updated.");
  }

  // Enforce Emergency Stop before any execution
  const stopState = await isEmergencyStopActive();
  if (stopState.halted) {
    return fail(
      `Emergency Execution Stop is active (${stopState.reason ?? "halted by operator"}). Clear emergency stop to resume.`,
      ["emergency_stop_active"],
      423
    );
  }

  if (raw.action === "deliverable") {
    const parsedDoc = DeliverableSchema.safeParse(raw);
    if (!parsedDoc.success) {
      return fail(
        "Invalid deliverable parameters.",
        parsedDoc.error.issues.map((i) => i.message),
        400
      );
    }
    const deliverable = buildAutonomousDeliverable(parsedDoc.data);
    await writeAudit(
      guard.session,
      "alamin_ai.deliverable.generate",
      "AlaminAiWorkstation",
      deliverable.format,
      { format: deliverable.format, filename: deliverable.filename }
    );
    return ok({ deliverable }, "Deliverable generated.");
  }

  const parsed = TurnBodySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Invalid Alamin AI command payload.",
      parsed.error.issues.map((i) => i.message),
      400
    );
  }

  void parsed.data.history;
  let conversationId: string;
  try {
    const resolved = await resolveAiConversation({
      userId: guard.session.userId,
      conversationId: parsed.data.conversationId,
      title: "Alamin AI Command Center",
      capability: parsed.data.capability,
    });
    conversationId = resolved.conversationId;
  } catch {
    return fail("Conversation not found or unavailable.", ["conversation_not_found"], 404);
  }

  const idempotencyKey = parsed.data.idempotencyKey ?? randomUUID();
  const provider = resolveChatProvider(parsed.data.preferredProvider);
  const requestedModel = parsed.data.preferredModel?.trim() ?? "";
  const requestHash = aiConversationRequestHash({
    conversationId,
    message: parsed.data.message,
    capability: parsed.data.capability,
    provider,
    model: requestedModel,
  });
  const startedAt = Date.now();
  const taskSummary = summarizePromptSafely(parsed.data.message);
  let executionId: string | null = null;

  try {
    const identity = await ensureCanonicalAgentIdentity();
    const previousExecution = await db.agentExecution.findUnique({
      where: { userId_idempotencyKey: { userId: guard.session.userId, idempotencyKey } },
      select: { id: true, requestHash: true },
    });
    if (previousExecution) {
      if (previousExecution.requestHash !== requestHash) {
        return fail("Idempotency key was already used for a different request.", ["idempotency_conflict"], 409);
      }
      return fail("This command was already submitted; no second provider request was made.", ["duplicate_request"], 409);
    }
    const execution = await db.agentExecution.create({
      data: {
        id: randomUUID(),
        userId: guard.session.userId,
        conversationId,
        agentIdentityId: identity.id,
        capability: parsed.data.capability,
        idempotencyKey,
        requestHash,
        status: "accepted",
        requestedProvider: provider,
        requestedModel: requestedModel || null,
      },
      select: { id: true },
    });
    executionId = execution.id;
    await db.agentExecution.updateMany({
      where: { id: executionId, status: "accepted" },
      data: { status: "validated" },
    });
    const priorContext = await loadAiConversationContext(conversationId, { userId: guard.session.userId });

    // Retrieve provider-independent structured personal memories (only verified items)
    const memStart = Date.now();
    const verifiedMemories = await listPersonalMemories({
      userId: guard.session.userId,
      onlyVerified: true,
      limit: 6,
    });
    const memDuration = Date.now() - memStart;
    await appendAiConversationMessage({
      conversationId,
      userId: guard.session.userId,
      executionId,
      role: "user",
      content: parsed.data.message,
    });
    await db.agentExecution.updateMany({
      where: { id: executionId, status: "validated" },
      data: { status: "running" },
    });

    const circuitHit = detectCircuitFromPrompt(parsed.data.message);
    const geoHit = detectGeoRouteFromPrompt(parsed.data.message);

    const circuitPayload = circuitHit.matched
      ? buildCircuitSchematic(circuitHit.mcu, circuitHit.peripheral)
      : null;
    const geoPayload = geoHit.matched
      ? computeGreatCircleRoute(geoHit.originCode, geoHit.destinationCode)
      : null;

    const result = await runCanonicalAgentTurn({
      userId: guard.session.userId,
      role: guard.session.role,
      capability: parsed.data.capability,
      history: priorContext.messages,
      contextSummary: priorContext.summary,
      message: parsed.data.message,
      preferredProvider: provider,
      ...(parsed.data.preferredModel ? { preferredModel: parsed.data.preferredModel } : {}),
      signal: req.signal,
    });

    await appendAiConversationMessage({
      conversationId,
      userId: guard.session.userId,
      executionId,
      role: "assistant",
      content: result.content,
      provider: result.providerUsed,
      model: result.modelUsed,
    });
    await db.agentExecution.updateMany({
      where: { id: executionId, status: "running" },
      data: { status: "succeeded", finishedAt: new Date() },
    });

    const totalLatencyMs = Date.now() - startedAt;

    // Build Safe Agent Execution Timeline (zero hidden model CoT exposure)
    const executionTimeline: SafeExecutionStep[] = [
      {
        id: "tl-identity-memory",
        requestedTask: taskSummary,
        agentIdentity: identity.id,
        toolSelected: "personal_intelligence.memory_gate",
        toolInputSummary: `capability=${parsed.data.capability}, verifiedMemories=${verifiedMemories.length}`,
        sourceReferences: verifiedMemories.map((m) => ({
          label: m.title,
          ref: `memory:${m.id}`,
        })),
        executionStatus: "succeeded",
        durationMs: Math.max(2, memDuration),
        outputSummary: `Grounded canonical identity '${identity.displayName}' with ${verifiedMemories.length} verified personal memory item(s).`,
        errorDetails: null,
        approvalRequired: false,
      },
    ];

    if (circuitPayload) {
      executionTimeline.push({
        id: "tl-circuit",
        requestedTask: taskSummary,
        agentIdentity: identity.id,
        toolSelected: "hardware.circuit_solver",
        toolInputSummary: `mcu=${circuitPayload.mcu.id}, peripheral=${circuitPayload.peripheral.id}`,
        sourceReferences: [{ label: circuitPayload.title, ref: `schematic:${circuitPayload.id}` }],
        executionStatus: "succeeded",
        durationMs: 5,
        outputSummary: `Generated ${circuitPayload.wires.length}-wire schematic with ${circuitPayload.mcu.logicVoltage} safety notes.`,
        errorDetails: null,
        approvalRequired: false,
      });
    }

    if (geoPayload) {
      executionTimeline.push({
        id: "tl-geodesic",
        requestedTask: taskSummary,
        agentIdentity: identity.id,
        toolSelected: "geospatial.great_circle_solver",
        toolInputSummary: `${geoPayload.origin.code} -> ${geoPayload.destination.code}`,
        sourceReferences: [
          {
            label: `${geoPayload.origin.city} to ${geoPayload.destination.city}`,
            ref: `route:${geoPayload.origin.code}-${geoPayload.destination.code}`,
          },
        ],
        executionStatus: "succeeded",
        durationMs: 4,
        outputSummary: `Computed ${geoPayload.distanceKm.toLocaleString()} km geodesic arc (~${geoPayload.estimatedFlightHours}h).`,
        errorDetails: null,
        approvalRequired: false,
      });
    }

    for (let i = 0; i < result.toolTraces.length; i++) {
      const t = result.toolTraces[i];
      executionTimeline.push({
        id: `tl-tool-${i}`,
        requestedTask: taskSummary,
        agentIdentity: identity.id,
        toolSelected: t.tool,
        toolInputSummary: summarizePromptSafely(JSON.stringify(t.args)),
        sourceReferences: (t.sources ?? []).map((s) => ({
          label: s.title,
          ref: s.url,
        })),
        executionStatus: t.ok ? "succeeded" : "fallback",
        durationMs: t.durationMs,
        outputSummary: t.summary,
        errorDetails: t.ok ? null : t.summary,
        approvalRequired: false,
      });
    }

    executionTimeline.push({
      id: "tl-inference",
      requestedTask: taskSummary,
      agentIdentity: identity.id,
      toolSelected: `provider_gateway.${result.providerUsed}`,
      toolInputSummary: `model=${result.modelUsed}, tier=${result.tierUsed}`,
      sourceReferences: [],
      executionStatus: "succeeded",
      durationMs: result.latencyMs,
      outputSummary: `Delivered response via ${result.providerName} (${result.cached ? "cached" : "live"}). External side effects remain approval-gated.`,
      errorDetails: null,
      approvalRequired: false,
    });

    await writeAudit(
      guard.session,
      "alamin_ai.command.turn",
      "AlaminAiCore",
      identity.id,
      {
        capability: parsed.data.capability,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        latencyMs: totalLatencyMs,
        toolsCount: result.toolTraces.length,
      }
    );

    // Explicitly omit `result.reasoning` so private model Chain-of-Thought is never leaked
    return ok(
      {
        agentId: identity.id,
        agentName: identity.displayName,
        capability: parsed.data.capability,
        conversationId,
        executionId,
        content: result.content,
        providerUsed: result.providerUsed,
        providerName: result.providerName,
        modelUsed: result.modelUsed,
        latencyMs: totalLatencyMs,
        cached: result.cached,
        executionTimeline,
        circuitSchematic: circuitPayload,
        geoRoute: geoPayload,
      },
      "Alamin AI response ready."
    );
  } catch (e) {
    if (executionId) {
      await db.agentExecution.updateMany({
        where: { id: executionId },
        data: { status: "failed", finishedAt: new Date(), errorCode: (e as { code?: string })?.code ?? "command_failed" },
      }).catch(() => {});
    }
    const code = (e as { code?: string })?.code === "EMERGENCY_STOP_ACTIVE" ? "emergency_stop_active" : "command_failed";
    return fail(
      code === "emergency_stop_active" ? "Emergency Execution Stop is active." : "Alamin AI could not complete or persist this turn.",
      [code],
      code === "emergency_stop_active" ? 423 : 502
    );
  }
}
