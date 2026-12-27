# Bangla voice

## Status

| Capability | Status | Evidence |
|---|---|---|
| Bangla speech input (STT) on the server | IMPLEMENTED (pre-existing) | Groq Whisper path in `transcribeFreeSpeech` (`src/lib/ai/free-router.ts`). Requires a Groq key. |
| Bangla speech output in the browser | IMPLEMENTED (pre-existing) | `speechSynthesis` with `bn-BD`, in `floating-voice-assistant.tsx`. Quality depends on the browser or OS voices. |
| Server-side Bangla TTS (Azure Neural bn-BD / bn-IN) | LOCALLY VERIFIED | `tests/unit/bangla-tts.test.ts`, `tests/unit/bangla-tts-route.test.ts` |
| Assistant uses the server voice first, browser voice as fallback | LOCALLY VERIFIED (code path; no browser test) | `floating-voice-assistant.tsx` |
| Live Azure synthesis | NOT PROVIDER VERIFIED | Needs an owner-held `AZURE_SPEECH_KEY` and region |
| Lip-sync avatar driven by audio timing | NOT IMPLEMENTED | `AloHuman` is unchanged |

## Endpoint

`GET /api/v1/voice/bangla-tts`
Returns `{ configured, voices }`. The key is never returned.

`POST /api/v1/voice/bangla-tts`
Body: `{ "text": string (1-800 chars), "voice"?: one of the voice IDs below }`.
Response: `audio/mpeg`. Errors:
- `400` invalid text, voice, or JSON
- `403` cross-origin
- `429` rate limited (20 per minute, 300 per day per IP)
- `503` `not_configured` (the client falls back to browser speech)
- `502` provider failure. The message never includes the key or the provider's response body.

Voices: `bn-BD-NabanitaNeural`, `bn-BD-PradeepNeural`, `bn-IN-TanishaaNeural`, `bn-IN-BashkarNeural`.

## Configuration

```
AZURE_SPEECH_KEY=""      # server-side only
AZURE_SPEECH_REGION=""   # e.g. eastus
```

The key is registered for log redaction. It is never sent to the browser. The provider host is fixed to `<region>.tts.speech.microsoft.com` and goes through the SSRF-protected pinned client.

## Limits and decisions

- Azure was chosen because no free provider in the platform list offers Bangla TTS. Azure's free tier is a monthly character allowance. Confirm the current terms before relying on it.
- Input is capped at 800 characters per request, to bound cost and latency.
- The public assistant may use this route, so it is rate limited. Authentication is not required.
- No audio is stored on the server.

## Owner actions

1. Create an Azure AI Speech resource, then set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` in the server environment.
2. Listen to the four voices and confirm which one fits the assistant.
3. Confirm the free-tier limits and the data-use terms.
