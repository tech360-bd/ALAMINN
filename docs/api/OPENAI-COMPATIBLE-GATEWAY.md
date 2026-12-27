# ALAMINN OpenAI-Compatible Gateway

ALAMINN exposes a stable, OpenAI-style interface so compatible applications and coding agents can use the platform's AI routing without depending on any individual upstream provider.

Implementation status: **LOCALLY VERIFIED** (unit and route-handler tests; the streaming path is also tested against a real loopback upstream over sockets, with no HTTP mocking). **Not PROVIDER VERIFIED**: no live upstream call was made. **Not STAGING/PRODUCTION VERIFIED**: no deployed environment was exercised.

## Base URL

Use your deployment's own origin. Do not hard-code a domain:

```
<ALAMINN_ORIGIN>/api/v1/gateway/v1
```

Endpoints:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/models` | Model discovery (configured providers only) |
| `POST` | `/chat/completions` | Chat completions (JSON or SSE with `stream: true`) |

## Authentication

Create an ALAMINN API key in **Admin → API Platform** and enable the **`chat:invoke`** scope. Send it as a bearer token:

```
Authorization: Bearer ak_live_...
```

- Keys are stored only as scrypt hashes. The raw key is shown once at creation.
- Each key has a per-minute rate limit (set when the key is created).
- Revoke a key in the same screen; revocation takes effect on the next request.
- `chat:invoke` is separate from `copilot:invoke`. Existing keys do not gain this scope automatically.
- These keys are unrelated to MCP access tokens (`/api/v1/mcp`).

## Model IDs

| `model` value | Behaviour |
|---|---|
| omitted or `alamin-ai` | Automatic routing across configured providers with failover |
| `<provider>/<model>` | Pinned to that provider and model. Platform failover can still apply; the response reports the actual provider. |

Example pinned ID: `cerebras/llama3.1-8b`. Only models in the platform catalogue are accepted. Arbitrary upstream URLs or model names return `404 model_not_found`.

## Chat completions

Request (subset of the OpenAI schema):

| Field | Support |
|---|---|
| `model` | Supported (see above) |
| `messages` | Supported. Roles `system`, `developer`, `user`, `assistant`. The last non-system message must be `user`. Max 100 messages, 64,000 characters per message. |
| `content` | String, or array of `{"type":"text","text":...}` parts. Other part types are rejected with `unsupported_content`. |
| `temperature` | 0–2 |
| `max_tokens` / `max_completion_tokens` | 1–4000 |
| `stream` | Supported as SSE, see limits below |
| `n` | Only `1` |
| `tools`, `tool_choice`, `functions` | **Rejected** with `unsupported_feature` (not yet bridged) |
| `response_format` | **Rejected** with `unsupported_feature` |

Request body limit: 256 KiB.

Example:

```bash
curl -sS "$ALAMINN_ORIGIN/api/v1/gateway/v1/chat/completions" \
  -H "Authorization: Bearer $ALAMINN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"alamin-ai","messages":[{"role":"user","content":"Hello"}]}'
```

Response (`200`):

```json
{
  "id": "chatcmpl-...",
  "object": "chat.completion",
  "created": 1767000000,
  "model": "alamin-ai",
  "choices": [{"index": 0, "message": {"role": "assistant", "content": "..."}, "finish_reason": "stop"}],
  "x_alamin": {"provider": "cerebras", "model": "llama3.1-8b"}
}
```

Notes:
- `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`) is included when the upstream provider reports counts. It is omitted otherwise, and the gateway never estimates it. Cached answers omit usage because no upstream tokens were used for that request.
- `x_alamin` reports which provider and model actually answered.
- Each response includes an `x-request-id` header for support correlation.

### Streaming

With `"stream": true` the response is `text/event-stream` in OpenAI chunk format and ends with `data: [DONE]`.

Each provider delta is forwarded as its own chunk as soon as it arrives. The stream is not buffered. The first event is read before the response is committed, so a provider that cannot start returns a normal JSON `503`/`502`, not an empty stream. If the upstream fails after output has begun, an in-band error frame (`failed mid-response`, with a reference ID) is sent, then `[DONE]`. Closing the client connection cancels the upstream request.

Provider failover happens only before the first visible token. Once output has started, the stream never switches provider. Reasoning in `<think>` blocks is never forwarded. Safety phrase rewriting runs on a small held-back window (about 160 characters), so a guardrail phrase is never split across chunks.

### Errors

Error body (OpenAI shape):

```json
{"error": {"message": "...", "type": "invalid_request_error", "code": "unsupported_feature", "param": null}}
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `invalid_request` | Invalid JSON or parameters |
| 400 | `unsupported_feature` | Tools, `response_format`, or `n>1` requested |
| 400 | `unsupported_content` | Non-text content part |
| 401 / 403 / 429 | (ALAMINN envelope) | Missing or unknown key / missing `chat:invoke` scope / rate limit (`retry-after` header set) |
| 404 | `model_not_found` | Unknown model |
| 413 | `request_too_large` | Body or conversation over limit |
| 499 | — | Client disconnected |
| 502 | `upstream_unavailable` | Upstream provider failed. The response does not include provider details. |
| 503 | `upstream_unavailable` | No upstream model provider is configured. The local grounded fallback is never returned as a model answer. |

Authentication failures use the platform's existing error envelope (`{success:false, message, error, ...}`), not the OpenAI error shape.

## Model discovery

```bash
curl -sS "$ALAMINN_ORIGIN/api/v1/gateway/v1/models" -H "Authorization: Bearer $ALAMINN_API_KEY"
```

Returns `alamin-ai` plus `<provider>/<model>` entries for providers that are enabled and configured on the server. Provider keys and base URLs are never returned.

## Usage and audit

Each request writes one `ApiUsageLog` row (key ID, route, method, status, duration). The route is `/api/v1/gateway/v1/chat/completions` or `/api/v1/gateway/v1/models`. Prompt and response content are not stored in this log.

## Security properties

- Upstream routing uses the existing platform router, which applies SSRF-validated, DNS-pinned outbound requests.
- Provider keys are never sent to clients or logged in responses.
- Response cache entries are scoped per API key (`cacheScope`), so one client's cached answers are not served to another.
- Caller cancellation is propagated to the upstream request.

## Known limitations

- No tool or function calling.
- No image, audio, or file inputs.
- No per-key quota beyond the per-minute rate limit. Monthly quotas are not implemented.
- Pinned models can fall back to another provider under platform policy.
- Live provider behaviour has not been verified in this environment.
