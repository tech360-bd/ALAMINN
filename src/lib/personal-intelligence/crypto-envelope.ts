/**
 * Personal Intelligence Core — Encryption & Emergency Execution Gate
 * ==================================================================
 * 1. Encrypts sensitive personal memory items and meeting summaries at rest
 *    using ALAMINN's versioned AES-256-GCM envelope (`v2:` / `v2d:`).
 * 2. Provides an operator-controlled Emergency Execution Stop switch stored
 *    durably in `Setting` (`alamin.pi.emergency_stop`), halting autonomous
 *    agent turns, external provider sharing, and MCP write mutations immediately.
 */

import { db } from "@/lib/db";
import { decryptToken, encryptToken, isEncryptedTokenPayload } from "@/lib/social/crypto";

export const EMERGENCY_STOP_SETTING_KEY = "alamin.pi.emergency_stop";
export const EXTERNAL_PROVIDER_SHARING_KEY = "alamin.pi.allow_external_provider_pii";

export function encryptPersonalField(plaintext: string): string {
  return encryptToken(plaintext);
}

export function decryptPersonalField(stored: string | null | undefined): string {
  if (!stored) return "";
  if (isEncryptedTokenPayload(stored)) {
    return decryptToken(stored) ?? "[decryption_unavailable]";
  }
  return stored;
}

export async function isEmergencyStopActive(): Promise<{
  halted: boolean;
  reason: string | null;
  updatedAt: string | null;
}> {
  try {
    const row = await db.setting.findUnique({ where: { key: EMERGENCY_STOP_SETTING_KEY } });
    if (!row?.value) return { halted: false, reason: null, updatedAt: null };
    const parsed = JSON.parse(row.value) as { halted?: boolean; reason?: string };
    return {
      halted: Boolean(parsed.halted),
      reason: parsed.reason ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch {
    return { halted: false, reason: null, updatedAt: null };
  }
}

export async function setEmergencyStopState(input: {
  halted: boolean;
  reason?: string;
  actorId: string;
}): Promise<{ halted: boolean; reason: string | null; updatedAt: string }> {
  const payload = JSON.stringify({
    halted: input.halted,
    reason: input.halted ? (input.reason?.trim() || "Operator emergency stop engaged") : null,
    actorId: input.actorId,
    at: new Date().toISOString(),
  });
  const saved = await db.setting.upsert({
    where: { key: EMERGENCY_STOP_SETTING_KEY },
    create: { key: EMERGENCY_STOP_SETTING_KEY, value: payload },
    update: { value: payload },
  });
  return {
    halted: input.halted,
    reason: input.halted ? (input.reason?.trim() || "Operator emergency stop engaged") : null,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

export async function isExternalProviderCustomerDataAllowed(): Promise<boolean> {
  try {
    const row = await db.setting.findUnique({ where: { key: EXTERNAL_PROVIDER_SHARING_KEY } });
    return row?.value === "true";
  } catch {
    return false;
  }
}
