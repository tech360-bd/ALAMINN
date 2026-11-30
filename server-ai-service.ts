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

import "./src/lib/load-env";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { runFreeAiRouter } from "./src/lib/ai/free-router";
import { FREE_AI_PROVIDERS, type ModelSpeedTier } from "./src/lib/ai/free-providers";

const PORT = parseInt(process.env.AI_SERVICE_PORT || "8765", 10);
const HOST = (process.env.AI_SERVICE_HOST || "127.0.0.1").trim() || "127.0.0.1";
const MAX_BODY_BYTES = 128 * 1024;

function resolveGatewaySecret(): string | null {
  const candidate = (
    process.env.INTERNAL_SERVICE_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.JWT_SECRET ||
    ""
  ).trim();
  if (!candidate) return null;
  if (process.env.NODE_ENV === "production" && Buffer.byteLength(candidate, "utf8") < 32) {
    return null;
  }
  return candidate;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isAuthorized(req: IncomingMessage): boolean {
  const secret = resolveGatewaySecret();
  if (!secret) return false;
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : String(req.headers["x-internal-secret"] || "").trim();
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
  const requestId =
    (typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"]) ||
    `req_${Date.now()}`;
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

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
    try {
      const raw = await readBody(req);
      const parsed = JSON.parse(raw || "{}") as {
        prompt?: string;
        systemPrompt?: string;
        tier?: ModelSpeedTier;
        maxTokens?: number;
      };
      const prompt = (parsed.prompt || "").trim();
      if (!prompt) {
        sendJson(
          res,
          400,
          { success: false, error: { code: "INVALID_INPUT", message: "prompt is required" }, requestId },
          requestId,
        );
        return;
      }
      const result = await runFreeAiRouter({
        systemPrompt: parsed.systemPrompt || "You are a concise internal assistant.",
        messages: [{ role: "user", content: prompt }],
        tier: parsed.tier || "fast",
        maxTokens: Math.min(4000, Math.max(64, Number(parsed.maxTokens || 1024))),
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
    console.error("[AI Service] Refusing to start in production without >=32-byte INTERNAL_SERVICE_SECRET or AUTH_SECRET.");
    process.exit(1);
  }
  const server = createServer((req, res) => {
    void handleAiGatewayHttp(req, res);
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.maxRequestsPerSocket = 100;

  server.listen(PORT, HOST, () => {
    console.log(`[AI Service] Internal AI Gateway listening on http://${HOST}:${PORT}`);
  });

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
  return server;
}

if (process.env.MINI_SERVICE_NO_LISTEN !== "1" && require.main === module) {
  startAiGatewayServer();
}
