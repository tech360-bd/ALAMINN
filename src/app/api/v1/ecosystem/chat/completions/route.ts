import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import type { ApiKeyScope } from "@/lib/api-platform/keys";
import { logEcosystemUsage, verifyEcosystemRequest } from "@/lib/ecosystem/gateway";
import { readBoundedBytes } from "@/lib/http/bounded-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ROUTE = "/api/v1/ecosystem/chat/completions";
const Body = z.object({
  model: z.string().max(100).optional(),
  messages: z
    .array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().min(1).max(20_000) }))
    .min(1)
    .max(40),
  max_tokens: z.number().int().min(1).max(4000).optional(),
  stream: z.literal(false).optional(),
});

const error = (message: string, status: number) =>
  NextResponse.json({ error: { message } }, { status, headers: { "cache-control": "no-store" } });

/** OpenAI-compatible chat for the owner's other projects: one key, provider chosen by the router. */
export async function POST(req: NextRequest) {
  const started = Date.now();
  const bytes = await readBoundedBytes(req, 256 * 1024);
  if (!bytes.ok) return error("Invalid or oversized request body.", bytes.status);
  const rawBody = new TextDecoder().decode(bytes.bytes);
  const guard = await verifyEcosystemRequest(req, rawBody, { scope: "ai:chat" as ApiKeyScope, route: ROUTE });
  if (!guard.allowed) return guard.response;
  const done = async (response: NextResponse) => {
    await logEcosystemUsage(guard.credential ?? null, ROUTE, "POST", response.status, Date.now() - started);
    return response;
  };

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return done(error("Request body is not valid JSON.", 400));
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return done(error("Invalid request. Streaming is not supported.", 400));
  const { messages, max_tokens } = parsed.data;
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");

  try {
    const result = await runFreeAiRouter({
      ...(system ? { systemPrompt: system } : {}),
      messages: messages.filter((m) => m.role !== "system"),
      preferredProvider: "auto",
      bypassCache: true,
      ...(max_tokens ? { maxTokens: max_tokens } : {}),
      signal: req.signal,
    });
    // The upstream provider is deliberately not named in the response.
    return done(
      NextResponse.json(
        {
          id: `chatcmpl-${crypto.randomUUID()}`,
          object: "chat.completion",
          created: Math.floor(started / 1000),
          model: "alo-auto",
          choices: [{ index: 0, message: { role: "assistant", content: result.content }, finish_reason: "stop" }],
        },
        { headers: { "cache-control": "no-store" } },
      ),
    );
  } catch {
    return done(error("No AI provider is available right now.", 503));
  }
}
