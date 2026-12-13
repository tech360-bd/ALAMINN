/**
 * Language helpers for the public 3D assistant (English / Bangla).
 * Pure functions — safe to unit test without a browser.
 */

export type AssistantLanguage = "en" | "bn";

const BANGLA_SCRIPT_RE = /[ঀ-৿]/;
// Common Banglish (transliterated Bangla) tokens — only flag when several hit,
// to avoid false positives on English words like "ami" in other contexts.
const BANGLISH_TOKENS = new Set([
  "ami", "tumi", "apni", "amar", "tomar", "apnar", "ki", "kothay", "kobe", "kivabe",
  "keno", "hobe", "ache", "acen", "na", "hya", "banglay", "bangla", "dhonnobad",
  "shahajjo", "lagbe", "chaile", "parbo", "parben", "korte", "ekta", "chai", "ekhane",
  "okhane", "kemon", "bhalo", "kore", "theke", "bolun", "bolte", "holo", "ajke",
]);

/**
 * Detect Bangla from Bengali script (definitive) or Banglish tokens.
 * Returns "bn" for Bangla/Banglish, otherwise "en".
 */
export function detectLanguage(text: string): AssistantLanguage {
  if (!text) return "en";
  if (BANGLA_SCRIPT_RE.test(text)) return "bn";
  const tokens = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  let hits = 0;
  for (const t of tokens) {
    if (BANGLISH_TOKENS.has(t) && t !== "services") hits++;
  }
  return hits >= 2 ? "bn" : "en";
}

/** BCP-47 speech locale for a UI language. */
export function speechLangFor(lang: AssistantLanguage): string {
  return lang === "bn" ? "bn-BD" : "en-US";
}

export interface VoiceLike {
  lang: string;
  name?: string;
  default?: boolean;
}

/** Pick the best available speechSynthesis voice for a language (exact → prefix → default). */
export function pickVoiceForLanguage<T extends VoiceLike>(voices: T[], lang: AssistantLanguage): T | undefined {
  if (!voices.length) return undefined;
  const target = speechLangFor(lang).toLowerCase();
  const prefix = target.split("-")[0];
  return (
    voices.find((v) => v.lang?.toLowerCase() === target) ??
    voices.find((v) => v.lang?.toLowerCase().startsWith(prefix)) ??
    voices.find((v) => v.default) ??
    voices[0]
  );
}

export const BANGLA_SUGGESTIONS = [
  "ALO AI কি?",
  "আপনাদের সার্ভিসগুলো কি কি?",
  "আপনারা কি আমার ব্যবসা অটোমেশন করতে পারবেন?",
  "ডেস্কটপ অ্যাপ আছে কি?",
  "কিভাবে শুরু করব?",
  "মানুষের সাথে কথা বলতে চাই",
];

export const BANGLA_GREETING =
  "হ্যালো, আমি ALO AI — Alaminn.info-এর AI সহকারী। আপনি বাংলায় প্রশ্ন করতে পারেন, সার্ভিস সম্পর্কে জানতে পারেন, অথবা “মানুষের সাথে কথা বলতে চাই” বললে আমি কনসালটেশন রিকোয়েস্ট রেকর্ড করে দেব।";

export const BANGLA_FALLBACK_REPLY =
  "আমি Alaminn.info-এর পাবলিক AI সহকারী, কিন্তু এই মুহূর্তে কোনো AI মডেল প্রোভাইডার পৌঁছানো যাচ্ছে না, তাই লাইভ উত্তর দিতে পারছি না। তবুও নিচে আপনার কনসালটেশন রিকোয়েস্ট রেকর্ড করতে পারেন, অথবা সার্ভিসেস, ড্যাশবোর্ড ও কন্টাক্ট পেজ দেখুন।";

export const BANGLA_GUARDRAIL_REPLY =
  "আমি অভ্যন্তরীণ নির্দেশনা, ক্রেডেনশিয়াল বা ব্যক্তিগত সিস্টেম তথ্য শেয়ার করতে পারি না। তবে Alaminn.info / ALO AI সার্ভিস, সক্ষমতা এবং কীভাবে শুরু করবেন সে বিষয়ে সাহায্য করতে পারি।";
