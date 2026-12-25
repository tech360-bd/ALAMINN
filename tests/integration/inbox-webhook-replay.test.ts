import { createHmac } from "node:crypto";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { _resetEnv } from "@/lib/env";
import { POST as inboxWebhookPost } from "@/app/api/v1/webhooks/inbox/[channel]/route";

const TEST_SECRET = "unified-inbox-replay-secret-32-bytes-long";
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function signBody(body: string): string {
  return `sha256=${createHmac("sha256", TEST_SECRET).update(body).digest("hex")}`;
}

function requestFor(channel: string, payload: string): NextRequest {
  return new NextRequest(`http://localhost/api/v1/webhooks/inbox/${channel}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signBody(payload),
    },
    body: payload,
  });
}

function messagingPayload(channel: string, accountExternalId: string, messageId: string, timestamp = Date.now()): string {
  return JSON.stringify({
    entry: [
      {
        id: accountExternalId,
        messaging: [
          {
            sender: { id: `sender-${channel}-${suffix}`, name: "Replay Sender" },
            recipient: { id: accountExternalId },
            timestamp,
            message: { mid: messageId, text: `Signed ${channel} message ${suffix}` },
          },
        ],
      },
    ],
  });
}

async function post(channel: string, payload: string) {
  return inboxWebhookPost(requestFor(channel, payload), {
    params: Promise.resolve({ channel }),
  });
}

describe("Unified inbox signed webhook replay and idempotency", () => {
  beforeEach(() => {
    process.env.META_APP_SECRET = TEST_SECRET;
    delete process.env.WHATSAPP_APP_SECRET;
    delete process.env.WHATSAPP_WEBHOOK_SECRET;
    _resetEnv();
  });

  afterAll(async () => {
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it.each([
    { channel: "messenger", platform: "facebook" },
    { channel: "instagram", platform: "instagram" },
  ])("deduplicates a signed $channel replay without incrementing unread count", async ({ channel, platform }) => {
    const accountExternalId = `${channel}-account-${suffix}`;
    const messageId = `mid-${channel}-${suffix}`;
    const idempotencyKey = `${channel}:${messageId}`;
    await db.socialAccount.create({
      data: {
        platform,
        externalId: accountExternalId,
        displayName: `${channel} replay account`,
        status: "connected",
        responseMode: "approval",
        automationEnabled: false,
      },
    });
    const payload = messagingPayload(channel, accountExternalId, messageId);

    const first = await post(channel, payload);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      success: true,
      data: { results: [{ eventId: messageId, outcome: "ingested" }] },
    });

    const replay = await post(channel, payload);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      success: true,
      data: { results: [{ eventId: messageId, outcome: "duplicate" }] },
    });

    expect(await db.inboxMessage.count({ where: { idempotencyKey } })).toBe(1);
    const account = await db.socialAccount.findUnique({
      where: { platform_externalId: { platform, externalId: accountExternalId } },
      select: { id: true },
    });
    const conversation = await db.inboxConversation.findFirst({
      where: {
        channel,
        accountId: account?.id,
        externalThreadId: `sender-${channel}-${suffix}`,
      },
      select: { unreadCount: true },
    });
    expect(conversation?.unreadCount).toBe(1);
  });

  it("does not ingest a stale signed Messenger event", async () => {
    const channel = "messenger";
    const platform = "facebook";
    const accountExternalId = `stale-account-${suffix}`;
    const messageId = `mid-stale-${suffix}`;
    await db.socialAccount.create({
      data: { platform, externalId: accountExternalId, displayName: "Stale account", status: "connected" },
    });
    const payload = messagingPayload(channel, accountExternalId, messageId, Date.now() - 16 * 60_000);

    const response = await post(channel, payload);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { results: [] } });
    expect(await db.inboxMessage.count({ where: { idempotencyKey: `${channel}:${messageId}` } })).toBe(0);
  });

  it("handles concurrent duplicate deliveries without duplicate messages", async () => {
    const channel = "messenger";
    const platform = "facebook";
    const accountExternalId = `concurrent-account-${suffix}`;
    const messageId = `mid-concurrent-${suffix}`;
    await db.socialAccount.create({
      data: { platform, externalId: accountExternalId, displayName: "Concurrent account", status: "connected" },
    });
    const payload = messagingPayload(channel, accountExternalId, messageId);

    const responses = await Promise.all([post(channel, payload), post(channel, payload)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const outcomes = await Promise.all(responses.map((response) => response.json()));
    expect(outcomes.map((body) => body.data.results[0].outcome).sort()).toEqual(["duplicate", "ingested"]);
    expect(await db.inboxMessage.count({ where: { idempotencyKey: `${channel}:${messageId}` } })).toBe(1);
    const account = await db.socialAccount.findUnique({
      where: { platform_externalId: { platform, externalId: accountExternalId } },
      select: { id: true },
    });
    const conversation = await db.inboxConversation.findFirst({
      where: { channel, accountId: account?.id, externalThreadId: `sender-${channel}-${suffix}` },
      select: { unreadCount: true },
    });
    expect(conversation?.unreadCount).toBe(1);
  });

  it("namespaces provider idempotency keys by channel", async () => {
    const messageId = `shared-mid-${suffix}`;
    for (const [channel, platform] of [["messenger", "facebook"], ["instagram", "instagram"]] as const) {
      const accountExternalId = `${channel}-shared-account-${suffix}`;
      await db.socialAccount.create({
        data: { platform, externalId: accountExternalId, displayName: `${channel} shared id`, status: "connected" },
      });
      const response = await post(channel, messagingPayload(channel, accountExternalId, messageId));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        data: { results: [{ eventId: messageId, outcome: "ingested" }] },
      });
    }
    expect(await db.inboxMessage.count({ where: { providerMessageId: { in: [`messenger:${messageId}`, `instagram:${messageId}`] } } })).toBe(2);
  });
});
