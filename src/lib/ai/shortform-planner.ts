/**
 * Short-form clip planner over SRT transcripts.
 *
 * Finds candidate moments worth clipping from a long recording's subtitle
 * track: direct questions, specific numbers, hook phrases, strong opening
 * cues, healthy speech density, and clean (pause-free) delivery. This is a
 * PLANNER only — it renders nothing, uploads nothing, and posts nothing;
 * a human approves candidates before any export step exists.
 *
 * Concept adapted from AutoClip (MIT, commit 4acdc2d88a7c,
 * https://github.com/zhouxiaoka/autoclip) — see docs/agent-skills/SOURCES.md.
 * Independent re-implementation over cue timing/text signals; AutoClip's
 * desktop rendering pipeline (speaker tracking, reframing, caption burn-in)
 * is out of scope for this web codebase.
 */

export interface SrtCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface ShortformClipCandidate {
  startMs: number;
  endMs: number;
  durationSec: number;
  score: number;
  reasons: string[];
  excerpt: string;
  cueIndexes: number[];
}

export interface PlanShortformOptions {
  minDurationSec?: number;
  maxDurationSec?: number;
  maxClips?: number;
  hookPhrases?: string[];
}

export const DEFAULT_HOOK_PHRASES: readonly string[] = [
  "stop doing",
  "mistake",
  "you won't believe",
  "the truth is",
  "secret",
  "never do",
  "how to",
  "step by step",
  "game changer",
  "nobody tells you",
];

const SRT_TIME = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})/;

function toMs(h: string, m: string, s: string, ms: string): number {
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(ms);
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parse an SRT subtitle string into timed cues. Malformed blocks are skipped. */
export function parseSrt(input: string): SrtCue[] {
  const normalized = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n\s*\n/);
  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timeIdx = lines.findIndex((l) => SRT_TIME.test(l));
    if (timeIdx === -1) continue;
    const match = lines[timeIdx].match(SRT_TIME);
    if (!match) continue;
    const startMs = toMs(match[1], match[2], match[3], match[4]);
    const endMs = toMs(match[5], match[6], match[7], match[8]);
    if (endMs <= startMs) continue;
    const text = cleanCueText(lines.slice(timeIdx + 1).join(" "));
    if (!text) continue;
    cues.push({ index: cues.length + 1, startMs, endMs, text });
  }
  cues.sort((a, b) => a.startMs - b.startMs);
  cues.forEach((cue, i) => {
    cue.index = i + 1;
  });
  return cues;
}

interface CueSignals {
  hasQuestion: boolean;
  numbers: number;
  hook: boolean;
  exclamations: number;
  words: number;
  fillers: number;
  chars: number;
}

const FILLER_RE = /\b(um+|uh+|er+|you know|actually|basically)\b/gi;
const NUMBER_RE = /\d+(?:[.,]\d+)?%?/g;

function cueSignals(cue: SrtCue, hookPhrases: string[]): CueSignals {
  const text = cue.text;
  const lower = text.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean).length;
  return {
    hasQuestion: text.includes("?"),
    numbers: (text.match(NUMBER_RE) ?? []).length,
    hook: hookPhrases.some((p) => lower.includes(p)),
    exclamations: (text.match(/!/g) ?? []).length,
    words,
    fillers: (text.match(FILLER_RE) ?? []).length,
    chars: text.length,
  };
}

function scoreWindow(
  cues: SrtCue[],
  signals: CueSignals[],
  start: number,
  end: number, // inclusive cue index
  startMs: number,
  endMs: number,
): Pick<ShortformClipCandidate, "score" | "reasons"> {
  let score = 0;
  const reasons: string[] = [];
  let questions = 0;
  let numbers = 0;
  let hooks = 0;
  let exclamations = 0;
  let words = 0;
  let fillers = 0;
  let chars = 0;
  let longGaps = 0;
  for (let i = start; i <= end; i++) {
    const s = signals[i];
    if (s.hasQuestion) questions++;
    numbers += s.numbers;
    if (s.hook) hooks++;
    exclamations += s.exclamations;
    words += s.words;
    fillers += s.fillers;
    chars += s.chars;
    if (i > start && cues[i].startMs - cues[i - 1].endMs > 1500) longGaps++;
  }

  if (questions > 0) {
    score += Math.min(questions * 8, 24);
    reasons.push("contains direct question(s)");
  }
  if (numbers > 0) {
    score += Math.min(numbers * 4, 16);
    reasons.push("includes specific numbers or stats");
  }
  if (hooks > 0) {
    score += Math.min(hooks * 6, 18);
    reasons.push("contains hook phrase(s)");
  }
  if (exclamations > 0) {
    score += Math.min(exclamations * 2, 8);
  }

  const first = signals[start];
  if (first.hasQuestion || first.numbers > 0 || first.hook) {
    score += 10;
    reasons.push("strong first-3-seconds cue");
  }

  const durationSec = (endMs - startMs) / 1000;
  if (durationSec >= 30 && durationSec <= 60) {
    score += 8;
    reasons.push("duration in the 30-60s sweet spot");
  }

  const density = durationSec > 0 ? chars / durationSec : 0;
  if (density >= 9 && density <= 19) {
    score += 10;
    reasons.push("healthy speech density");
  } else if (density < 5) {
    score -= 8;
    reasons.push("sparse speech / dead air");
  } else if (density > 26) {
    score -= 6;
    reasons.push("speech too dense to follow");
  }

  if (longGaps > 0) {
    score -= Math.min(longGaps * 3, 12);
    reasons.push("long pauses inside the clip");
  }

  const fillerRate = words > 0 ? (fillers / words) * 100 : 0;
  if (fillerRate > 8) {
    score -= 10;
    reasons.push("high filler-word density");
  } else if (fillerRate > 4) {
    score -= 5;
    reasons.push("noticeable filler words");
  }

  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

/**
 * Rank clip candidates from timed cues. Windows are scored deterministically;
 * selection is greedy by score with a strict no-overlap rule. Returns the
 * accepted candidates in chronological order.
 */
export function planShortformClips(
  cues: SrtCue[],
  options: PlanShortformOptions = {},
): ShortformClipCandidate[] {
  if (cues.length === 0) return [];
  const minSec = Math.max(5, options.minDurationSec ?? 20);
  const maxSec = Math.max(minSec, options.maxDurationSec ?? 90);
  const minMs = minSec * 1000;
  const maxMs = maxSec * 1000;
  const maxClips = Math.min(Math.max(options.maxClips ?? 5, 1), 20);
  const hookPhrases = (options.hookPhrases ?? DEFAULT_HOOK_PHRASES).map((p) =>
    p.toLowerCase(),
  );
  const signals = cues.map((c) => cueSignals(c, hookPhrases));

  type Scored = ShortformClipCandidate;
  const scored: Scored[] = [];
  for (let i = 0; i < cues.length; i++) {
    for (let j = i; j < cues.length; j++) {
      const span = cues[j].endMs - cues[i].startMs;
      if (span > maxMs) break;
      if (span < minMs) continue;
      const { score, reasons } = scoreWindow(
        cues,
        signals,
        i,
        j,
        cues[i].startMs,
        cues[j].endMs,
      );
      scored.push({
        startMs: cues[i].startMs,
        endMs: cues[j].endMs,
        durationSec: Math.round((span / 1000) * 10) / 10,
        score,
        reasons,
        excerpt: cues
          .slice(i, j + 1)
          .map((c) => c.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .slice(0, 240),
        cueIndexes: cues.slice(i, j + 1).map((c) => c.index),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
  const accepted: Scored[] = [];
  for (const cand of scored) {
    if (accepted.length >= maxClips) break;
    const overlaps = accepted.some(
      (a) => cand.startMs < a.endMs && cand.endMs > a.startMs,
    );
    if (!overlaps) accepted.push(cand);
  }
  accepted.sort((a, b) => a.startMs - b.startMs);
  return accepted;
}
