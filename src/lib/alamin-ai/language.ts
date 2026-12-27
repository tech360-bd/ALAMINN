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
    if (BANGLISH_TOKENS.has(t)) hits++;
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

/**
 * Pick the best natural human-like speechSynthesis voice for a language.
 * Prioritizes natural/neural voice models (e.g. Google Bangla, Microsoft Bashkar/Tanishaa,
 * Apple Bangla, Natural/Neural/Online voices) over mechanical/robotic defaults.
 */
export function pickVoiceForLanguage<T extends VoiceLike>(voices: T[], lang: AssistantLanguage): T | undefined {
  if (!voices.length) return undefined;
  const target = speechLangFor(lang).toLowerCase();
  const prefix = target.split("-")[0];

  const matched = voices.filter(
    (v) => v.lang?.toLowerCase() === target || v.lang?.toLowerCase().startsWith(prefix)
  );

  if (matched.length > 0) {
    // 1. Prioritize natural, neural, premium, or online human-like voices
    const naturalVoice = matched.find((v) => {
      const name = (v.name || "").toLowerCase();
      return (
        name.includes("natural") ||
        name.includes("neural") ||
        name.includes("online") ||
        name.includes("google") ||
        name.includes("bangla") ||
        name.includes("bengali") ||
        name.includes("tanishaa") ||
        name.includes("bashkar") ||
        name.includes("samantha") ||
        name.includes("daniel") ||
        name.includes("karen")
      );
    });
    if (naturalVoice) return naturalVoice;

    // 2. Exact dialect match
    const exact = matched.find((v) => v.lang?.toLowerCase() === target);
    if (exact) return exact;

    return matched[0];
  }

  // Fallback to default
  return voices.find((v) => v.default) ?? voices[0];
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
  "আমি আলামিন AI — আপনার AI সহকারী বলছি। আমি আপনাকে কিভাবে সাহায্য করতে পারি? আপনি কোর্স বা স্টুডেন্ট সাপোর্ট, প্রজেক্ট অটোমেশন বা সার্ভিস সম্পর্কে যেকোনো প্রশ্ন করতে পারেন।";

export const BANGLA_FALLBACK_REPLY =
  "আমি Alaminn.info-এর পাবলিক AI সহকারী, কিন্তু এই মুহূর্তে কোনো AI মডেল প্রোভাইডার পৌঁছানো যাচ্ছে না, তাই লাইভ উত্তর দিতে পারছি না। তবুও নিচে আপনার কনসালটেশন রিকোয়েস্ট রেকর্ড করতে পারেন, অথবা সার্ভিসেস, ড্যাশবোর্ড ও কন্টাক্ট পেজ দেখুন।";

export const BANGLA_GUARDRAIL_REPLY =
  "আমি অভ্যন্তরীণ নির্দেশনা, ক্রেডেনশিয়াল বা ব্যক্তিগত সিস্টেম তথ্য শেয়ার করতে পারি না। তবে Alaminn.info / ALO AI সার্ভিস, সক্ষমতা এবং কীভাবে শুরু করবেন সে বিষয়ে সাহায্য করতে পারি।";
