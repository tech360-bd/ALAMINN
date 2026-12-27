/**
 * Server-side Bangla text-to-speech through Azure AI Speech (Neural voices).
 *
 * Why this provider: the free-provider list has no Bangla TTS. Azure's Neural
 * voices include bn-BD and bn-IN. Azure's free (F0) tier is a monthly character
 * allowance; the owner must confirm the current terms before relying on it.
 *
 * The key stays on the server. It is registered for log redaction and is never
 * returned to the browser. The host is fixed to the validated region, and the
 * request goes through the SSRF-protected pinned HTTP client.
 */
import { pinnedConfiguredRequest } from "@/lib/security/ssrf";
import { registerSensitiveValue } from "@/lib/http/safe-error";

export const BANGLA_VOICES = [
  { id: "bn-BD-NabanitaNeural", label: "Bangla (Bangladesh), female", locale: "bn-BD" },
  { id: "bn-BD-PradeepNeural", label: "Bangla (Bangladesh), male", locale: "bn-BD" },
  { id: "bn-IN-TanishaaNeural", label: "Bangla (India), female", locale: "bn-IN" },
  { id: "bn-IN-BashkarNeural", label: "Bangla (India), male", locale: "bn-IN" },
] as const;

export type BanglaVoiceId = (typeof BANGLA_VOICES)[number]["id"];

export const DEFAULT_BANGLA_VOICE: BanglaVoiceId = "bn-BD-NabanitaNeural";
export const MAX_TTS_CHARS = 800;
const OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const REGION_RE = /^[a-z][a-z0-9]{1,30}$/;

export class BanglaTtsError extends Error {
  constructor(
    message: string,
    readonly code: "not_configured" | "invalid_input" | "upstream_error",
    readonly status: number,
  ) {
    super(message);
    this.name = "BanglaTtsError";
  }
}

export interface BanglaTtsConfig {
  key: string;
  region: string;
}

/** Reads server-side configuration. Returns null when voice is not configured. */
export function readBanglaTtsConfig(env: Record<string, string | undefined> = process.env): BanglaTtsConfig | null {
  const key = (env.AZURE_SPEECH_KEY ?? "").trim();
  const region = (env.AZURE_SPEECH_REGION ?? "").trim().toLowerCase();
  if (!key || !REGION_RE.test(region)) return null;
  registerSensitiveValue(key);
  return { key, region };
}

export function isBanglaVoice(id: string): id is BanglaVoiceId {
  return BANGLA_VOICES.some((v) => v.id === id);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** SSML for one utterance. Text is XML-escaped and cannot add markup. */
export function buildBanglaSsml(text: string, voice: BanglaVoiceId): string {
  const voiceDef = BANGLA_VOICES.find((v) => v.id === voice)!;
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voiceDef.locale}">` +
    `<voice name="${voice}">${escapeXml(text)}</voice>` +
    `</speak>`
  );
}

export function validateTtsInput(input: { text?: unknown; voice?: unknown }): { text: string; voice: BanglaVoiceId } {
  if (typeof input.text !== "string") throw new BanglaTtsError("text is required", "invalid_input", 400);
  const text = input.text.replace(/\s+/g, " ").trim();
  if (text.length === 0 || text.length > MAX_TTS_CHARS) {
    throw new BanglaTtsError(`text must be 1-${MAX_TTS_CHARS} characters`, "invalid_input", 400);
  }
  const voice = input.voice === undefined ? DEFAULT_BANGLA_VOICE : input.voice;
  if (typeof voice !== "string" || !isBanglaVoice(voice)) {
    throw new BanglaTtsError("unsupported voice", "invalid_input", 400);
  }
  return { text, voice };
}

export type SpeechRequestFn = typeof pinnedConfiguredRequest;

/**
 * Synthesizes speech. `request` is injectable for tests. Production uses the
 * pinned, SSRF-protected client. Errors never include the key or the response body.
 */
export async function synthesizeBanglaSpeech(
  input: { text?: unknown; voice?: unknown },
  opts: { config?: BanglaTtsConfig | null; request?: SpeechRequestFn; timeoutMs?: number } = {},
): Promise<{ audio: Buffer; contentType: string; voice: BanglaVoiceId }> {
  const { text, voice } = validateTtsInput(input);
  const config = opts.config === undefined ? readBanglaTtsConfig() : opts.config;
  if (!config) throw new BanglaTtsError("Bangla voice is not configured", "not_configured", 503);

  const request = opts.request ?? pinnedConfiguredRequest;
  const url = `https://${config.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
  let res;
  try {
    res = await request(url, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": config.key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
        "User-Agent": "alaminn-bangla-tts",
      },
      body: buildBanglaSsml(text, voice),
      timeoutMs: opts.timeoutMs ?? 15000,
      maxResponseBytes: 5 * 1024 * 1024,
    });
  } catch {
    // Do not include the underlying error: it can echo request details.
    throw new BanglaTtsError("Bangla voice provider unreachable", "upstream_error", 502);
  }
  if (res.status !== 200 || res.body.length === 0) {
    throw new BanglaTtsError(`Bangla voice provider returned HTTP ${res.status}`, "upstream_error", 502);
  }
  return { audio: res.body, contentType: "audio/mpeg", voice };
}
