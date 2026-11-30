/**
 * Outbound webhooks — signed event delivery with DNS-pinned SSRF protection,
 * encrypted signing secrets at rest, and isolated endpoint testing.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { db } from "@/lib/db";
import {
  decryptToken,
  encryptToken,
  isEncryptedTokenPayload,
} from "@/lib/social/crypto";
import {
  assertSafeOutboundUrl,
  assertSafeOutboundUrlSync,
} from "@/lib/security/ssrf";

export const WEBHOOK_EVENTS = [
  "contact.created",
  "contact.updated",
  "contact.merged",
  "inquiry.created",
  "opportunity.stage_changed",
  "application.created",
  "lead.imported",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 3;
const MAX_PAYLOAD_BYTES = 64 * 1024;

export function signWebhookPayload(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: number,
  rawBody: string,
  providedHex: string,
): boolean {
  const expected = signWebhookPayload(secret, timestamp, rawBody);
  if (expected.length !== providedHex.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(providedHex, "utf8"));
  } catch {
    return false;
  }
}

export function encryptWebhookSecret(rawSecret: string): string {
  const trimmed = rawSecret.trim();
  if (isEncryptedTokenPayload(trimmed)) return trimmed;
  return encryptToken(trimmed);
}

export function resolveWebhookSecret(storedSecret: string): string {
  const trimmed = storedSecret.trim();
  if (isEncryptedTokenPayload(trimmed)) {
    const plain = decryptToken(trimmed);
    if (!plain) throw new Error("Webhook signing secret could not be decrypted.");
    return plain;
  }
  return trimmed;
}

export function maskWebhookSecret(storedSecret: string | null | undefined): string | null {
  if (!storedSecret) return null;
  try {
    const plain = resolveWebhookSecret(storedSecret);
    return plain.length > 8 ? `whsec_••••${plain.slice(-4)}` : "••••";
  } catch {
    return "••••";
  }
}

export interface WebhookEmitResult {
  event: WebhookEvent;
  endpoints: number;
  delivered: number;
  failed: number;
}

export function guardWebhookUrl(raw: string): URL {
  return assertSafeOutboundUrlSync(raw, { requireHttps: true });
}

/**
 * Validates a webhook URL before persistence (POST/PUT): enforces HTTPS,
 * blocks private/loopback/link-local/IMDS IPv4 & IPv6 literals, and optionally
 * verifies DNS resolves exclusively to public addresses.
 */
export async function validateWebhookEndpointUrl(
  raw: string,
  options: { resolveDns?: boolean } = {},
): Promise<URL> {
  const shouldResolveDns =
    options.resolveDns ?? (process.env.NODE_ENV === "production" || process.env.WEBHOOK_VERIFY_DNS === "1");
  const { url } = await assertSafeOutboundUrl(raw, {
    requireHttps: true,
    resolveDns: shouldResolveDns,
  });
  return url;
}

/** Injected fetch for unit tests (defaults to DNS-pinned HTTPS delivery). */
export type WebhookFetch = (url: string, init: RequestInit) => Promise<Response>;
let webhookFetch: WebhookFetch | null = null;
export function setWebhookFetchForTests(fn: WebhookFetch | null): void {
  webhookFetch = fn;
}

async function postPinnedHttps(
  targetUrl: URL,
  headers: Record<string, string>,
  body: string,
): Promise<{ status: number }> {
  const { pinnedAddress } = await assertSafeOutboundUrl(targetUrl.toString(), {
    requireHttps: true,
    resolveDns: true,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  return new Promise<{ status: number }>((resolve, reject) => {
    const req = httpsRequest(
      targetUrl,
      {
        method: "POST",
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(pinnedAddress
          ? {
              family: pinnedAddress.family,
              lookup: (_host, _opts, cb) => cb(null, pinnedAddress.address, pinnedAddress.family),
            }
          : {}),
        headers: {
          ...headers,
          "Content-Length": String(Buffer.byteLength(body, "utf8")),
        },
      },
      (res) => {
        const status = res.statusCode ?? 502;
        res.resume();
        resolve({ status });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function deliverOnce(
  url: string,
  storedSecret: string,
  event: WebhookEvent,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  const body = JSON.stringify({ event, sentAt: new Date().toISOString(), data: payload });
  if (Buffer.byteLength(body, "utf8") > MAX_PAYLOAD_BYTES) {
    return { ok: false, error: "Payload exceeds the 64 KB webhook limit." };
  }

  let signingSecret: string;
  try {
    signingSecret = resolveWebhookSecret(storedSecret);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  let validatedUrl: URL;
  try {
    validatedUrl = guardWebhookUrl(url);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  const t = Math.floor(Date.now() / 1000);
  const signature = signWebhookPayload(signingSecret, t, body);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "ALAMINN-Webhooks/1.0",
    "X-ALAMINN-Event": event,
    "X-ALAMINN-Signature": `t=${t},v1=${signature}`,
  };

  try {
    if (webhookFetch) {
      const res = await webhookFetch(validatedUrl.toString(), {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        return { ok: false, error: `Redirects are forbidden for webhook endpoints (status ${res.status}).` };
      }
      if (res.status >= 200 && res.status < 300) return { ok: true };
      return { ok: false, error: `Endpoint responded with status ${res.status}.` };
    }

    const res = await postPinnedHttps(validatedUrl, headers, body);
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, error: `Redirects are forbidden for webhook endpoints (status ${res.status}).` };
    }
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, error: `Endpoint responded with status ${res.status}.` };
  } catch (e) {
    return { ok: false, error: (e as Error).message?.slice(0, 300) ?? "Delivery failed." };
  }
}

type WebhookDb = {
  webhookEndpoint: {
    findMany(args?: { where?: { status?: string } }): Promise<
      Array<{ id: string; url: string; events: string; secret: string }>
    >;
  };
  webhookDelivery: {
    create(args: { data: Record<string, unknown> }): Promise<{ id: string }>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
};

/**
 * Deliver a test event ONLY to the single specified endpoint `endpoint.id`,
 * never broadcasting to other active endpoints on the platform.
 */
export async function deliverSingleWebhookTest(
  endpoint: { id: string; url: string; events: string; secret: string },
  dbSeam: Pick<WebhookDb, "webhookDelivery"> = db as unknown as Pick<WebhookDb, "webhookDelivery">,
): Promise<{
  ok: boolean;
  event: WebhookEvent;
  attempts: number;
  lastError: string | null;
  deliveryId: string | null;
}> {
  let subscribed: string[] = [];
  try {
    subscribed = JSON.parse(endpoint.events || "[]");
  } catch {
    subscribed = [];
  }
  const candidate = subscribed.find((ev): ev is WebhookEvent =>
    (WEBHOOK_EVENTS as readonly string[]).includes(ev),
  );
  const testEvent: WebhookEvent = candidate ?? WEBHOOK_EVENTS[0];
  const payload = {
    test: true,
    endpointId: endpoint.id,
    message: "This is an isolated test delivery for this webhook endpoint.",
  };

  const delivery = await dbSeam.webhookDelivery
    .create({
      data: { endpointId: endpoint.id, event: testEvent, payload: "{}", status: "pending" },
    })
    .catch(() => null);

  let ok = false;
  let lastError: string | null = null;
  let attempts = 0;

  try {
    guardWebhookUrl(endpoint.url);
  } catch (err) {
    lastError = (err as Error).message;
    if (delivery) {
      await dbSeam.webhookDelivery
        .update({
          where: { id: delivery.id },
          data: {
            attempts: 1,
            status: "failed",
            lastError,
            payload: JSON.stringify(payload).slice(0, MAX_PAYLOAD_BYTES),
          },
        })
        .catch(() => undefined);
    }
    return { ok: false, event: testEvent, attempts: 1, lastError, deliveryId: delivery?.id ?? null };
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS && !ok; attempt++) {
    attempts = attempt;
    const outcome = await deliverOnce(endpoint.url, endpoint.secret, testEvent, payload);
    ok = outcome.ok;
    lastError = ok ? null : outcome.error ?? "Delivery failed.";
    if (delivery) {
      await dbSeam.webhookDelivery
        .update({
          where: { id: delivery.id },
          data: {
            attempts: attempt,
            status: ok ? "success" : "failed",
            lastError,
            deliveredAt: ok ? new Date() : null,
            payload: JSON.stringify(payload).slice(0, MAX_PAYLOAD_BYTES),
          },
        })
        .catch(() => undefined);
    }
  }

  return { ok, event: testEvent, attempts, lastError, deliveryId: delivery?.id ?? null };
}

export async function emitWebhookEvent(
  event: WebhookEvent,
  payload: Record<string, unknown>,
  dbSeam: WebhookDb = db as unknown as WebhookDb,
): Promise<WebhookEmitResult> {
  const result: WebhookEmitResult = { event, endpoints: 0, delivered: 0, failed: 0 };
  let endpoints: Array<{ id: string; url: string; events: string; secret: string }> = [];
  try {
    endpoints = await dbSeam.webhookEndpoint.findMany({ where: { status: "active" } });
  } catch {
    return result;
  }
  for (const ep of endpoints) {
    let subscribed: string[] = [];
    try {
      subscribed = JSON.parse(ep.events || "[]");
    } catch {
      subscribed = [];
    }
    if (!Array.isArray(subscribed) || !subscribed.includes(event)) continue;
    let url: URL;
    try {
      url = guardWebhookUrl(ep.url);
    } catch {
      result.failed++;
      continue;
    }
    result.endpoints++;
    const delivery = await dbSeam.webhookDelivery
      .create({
        data: { endpointId: ep.id, event, payload: "{}", status: "pending" },
      })
      .catch(() => null);
    let ok = false;
    let lastError: string | undefined;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !ok; attempt++) {
      const outcome = await deliverOnce(url.toString(), ep.secret, event, payload);
      ok = outcome.ok;
      lastError = outcome.error;
      if (delivery) {
        await dbSeam.webhookDelivery
          .update({
            where: { id: delivery.id },
            data: {
              attempts: attempt,
              status: ok ? "success" : "failed",
              lastError: ok ? null : lastError ?? null,
              deliveredAt: ok ? new Date() : null,
              payload: JSON.stringify(payload).slice(0, MAX_PAYLOAD_BYTES),
            },
          })
          .catch(() => undefined);
      }
    }
    if (ok) result.delivered++;
    else result.failed++;
  }
  return result;
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}
