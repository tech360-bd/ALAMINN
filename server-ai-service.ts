/**
 * Internal AI Model Service — Standalone HTTP Entry Point
 * ========================================================
 * Authenticated loopback-default gateway wrapping the repository's real
 * multi-provider AI router (`src/lib/ai/free-router.ts` & `src/lib/ai/free-providers.ts`).
 *
 * Security invariants:
 * - Binds to `127.0.0.1` by default (`AI_SERVICE_HOST`).
 * - Fails closed unless `INTERNAL_SERVICE_SECRET` or `AUTH_SECRET` (>= 32 bytes in production) is configured;
 *   never falls back to hardcoded `"dev-secret"` in production.
 * - Enforces bounded request payloads (128 KB) and strict timeouts.
 */

import { loadEnvConfig } from "./src/lib/load-env";
loadEnvConfig();

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { createHash, timingSafeEqual } from "node:crypto";
import { runFreeAiRouter } from "./src/lib/ai/free-router";
import { FREE_AI_PROVIDERS, type ModelSpeedTier } from "./src/lib/ai/free-providers";
import { resolveBindHostname } from "./mini-services/_shared/bun-shim";

const rawPort = Number.parseInt(process.env.AI_SERVICE_PORT || "8765", 10);
const PORT = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 8765;
const HOST = (process.env.AI_SERVICE_HOST || "127.0.0.1").trim() || "127.0.0.1";
const MAX_BODY_BYTES = 128 * 1024;
const REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;

function sanitizeRequestId(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (REQUEST_ID_RE.test(trimmed)) return trimmed;
  }
  return `req_${Date.now()}`;
}

function isBrowserIncoming(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.trim() !== "") return true;
  const sfs = typeof req.headers["sec-fetch-site"] === "string" ? req.headers["sec-fetch-site"].toLowerCase() : "";
  if (sfs && sfs !== "none") return true;
  const sfm = typeof req.headers["sec-fetch-mode"] === "string" ? req.headers["sec-fetch-mode"].toLowerCase() : "";
  return sfm === "cors" || sfm === "no-cors" || sfm === "navigate";
}

function resolveGatewaySecret(): string | null {
  // Dedicated internal-service credential only — never reuse AUTH_SECRET or JWT_SECRET.
  const candidate = (process.env.INTERNAL_SERVICE_SECRET || "").trim();
  if (!candidate) return null;
  const minBytes = process.env.NODE_ENV === "production" ? 32 : 16;
  if (Buffer.byteLength(candidate, "utf8") < minBytes) {
    return null;
  }
  return candidate;
}

function constantTimeEquals(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest();
  const digestB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

function isAuthorized(req: IncomingMessage): boolean {
  const secret = resolveGatewaySecret();
  if (!secret) return false;
  const authHeader = req.headers.authorization || "";
  const token = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : String(req.headers["x-internal-service-secret"] || req.headers["x-internal-secret"] || "").trim();
  if (!token) return false;
  return constantTimeEquals(token, secret);
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>, requestId: string) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Request-ID": requestId,
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const part of req) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("payload_too_large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleAiGatewayHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestId = sanitizeRequestId(req.headers["x-request-id"]);
  if (isBrowserIncoming(req) || (req.method || "").toUpperCase() === "OPTIONS") {
    sendJson(
      res,
      403,
      { success: false, error: { code: "FORBIDDEN", message: "Browser requests to internal services are forbidden." }, requestId },
      requestId,
    );
    return;
  }
  let url: URL;
  try {
    url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  } catch {
    sendJson(
      res,
      400,
      { success: false, error: { code: "BAD_REQUEST", message: "Malformed request URL." }, requestId },
      requestId,
    );
    return;
  }

  if (url.pathname === "/health" && req.method === "GET") {
    sendJson(
      res,
      200,
      {
        status: "healthy",
        service: "server-ai-service",
        host: HOST,
        port: PORT,
        providersRegistered: FREE_AI_PROVIDERS.length,
        timestamp: new Date().toISOString(),
      },
      requestId,
    );
    return;
  }

  if (!isAuthorized(req)) {
    sendJson(
      res,
      401,
      {
        success: false,
        error: { code: "UNAUTHORIZED", message: "Valid internal bearer/secret required." },
        requestId,
      },
      requestId,
    );
    return;
  }

  if ((url.pathname === "/models" || url.pathname === "/api/v1/model-status") && req.method === "GET") {
    sendJson(
      res,
      200,
      {
        success: true,
        models: FREE_AI_PROVIDERS.map((p) => ({
          id: p.id,
          name: p.name,
          models: p.models,
          requiresKey: p.requiresKey,
        })),
        requestId,
      },
      requestId,
    );
    return;
  }

  if (url.pathname === "/api/v1/inference" && req.method === "POST") {
    let parsed: {
      prompt?: string;
      systemPrompt?: string;
      tier?: ModelSpeedTier;
      maxTokens?: number;
    };
    try {
      const raw = await readBody(req);
      parsed = JSON.parse(raw || "{}") as typeof parsed;
    } catch (err) {
      const isLarge = err instanceof Error && err.message === "payload_too_large";
      sendJson(
        res,
        isLarge ? 413 : 400,
        {
          success: false,
          error: {
            code: isLarge ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST",
            message: isLarge ? "Payload exceeds 128 KB limit." : "Invalid JSON request.",
          },
          requestId,
        },
        requestId,
      );
      return;
    }
    const prompt = typeof parsed?.prompt === "string" ? parsed.prompt.trim() : "";
    if (!prompt) {
      sendJson(
        res,
        400,
        { success: false, error: { code: "INVALID_INPUT", message: "prompt is required" }, requestId },
        requestId,
      );
      return;
    }
    try {
      const rawMax = Number(parsed.maxTokens ?? 1024);
      const maxTokens = Number.isFinite(rawMax) ? Math.min(4000, Math.max(64, Math.floor(rawMax))) : 1024;
      const result = await runFreeAiRouter({
        systemPrompt: typeof parsed.systemPrompt === "string" && parsed.systemPrompt
          ? parsed.systemPrompt
          : "You are a concise internal assistant.",
        messages: [{ role: "user", content: prompt }],
        tier: parsed.tier || "fast",
        maxTokens,
      });
      sendJson(
        res,
        200,
        {
          success: true,
          data: {
            content: result.content,
            providerUsed: result.providerUsed,
            modelUsed: result.modelUsed,
            latencyMs: result.latencyMs,
          },
          requestId,
        },
        requestId,
      );
      return;
    } catch (err) {
      console.error("[AI Service] Inference router failed:", err instanceof Error ? err.message : String(err));
      sendJson(
        res,
        502,
        {
          success: false,
          error: { code: "UPSTREAM_ERROR", message: "AI provider inference failed." },
          requestId,
        },
        requestId,
      );
      return;
    }
  }

  sendJson(
    res,
    404,
    {
      success: false,
      error: { code: "NOT_FOUND", message: `Route ${req.method} ${url.pathname} not found` },
      requestId,
    },
    requestId,
  );
}

export function startAiGatewayServer() {
  if (process.env.NODE_ENV === "production" && !resolveGatewaySecret()) {
    console.error("[AI Service] Refusing to start in production without >=32-byte INTERNAL_SERVICE_SECRET.");
    process.exit(1);
  }
  const bindHost = resolveBindHostname(HOST);
  const server = createServer((req, res) => {
    handleAiGatewayHttp(req, res).catch((err: unknown) => {
      console.error("[AI Service] Unhandled request error:", err instanceof Error ? err.message : String(err));
      if (!res.writableEnded) {
        if (!res.headersSent) {
          sendJson(
            res,
            500,
            { success: false, error: { code: "INTERNAL_ERROR", message: "Internal server error." } },
            sanitizeRequestId(req.headers["x-request-id"]),
          );
        } else {
          res.end();
        }
      }
    });
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.maxRequestsPerSocket = 100;

  server.listen(PORT, bindHost, () => {
    console.log(`[AI Service] Internal AI Gateway listening on http://${bindHost}:${PORT}`);
  });

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
  return server;
}

const isEntrypoint =
  (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) ||
  (typeof process !== "undefined" &&
    Boolean(process.argv[1]) &&
    typeof import.meta?.url === "string" &&
    import.meta.url === pathToFileURL(process.argv[1]).href);

if (process.env.MINI_SERVICE_NO_LISTEN !== "1" && !process.env.VITEST && isEntrypoint) {
  startAiGatewayServer();
}
