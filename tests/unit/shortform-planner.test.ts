import { describe, expect, it } from "vitest";
import {
  parseSrt,
  planShortformClips,
  type SrtCue,
} from "@/lib/ai/shortform-planner";

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const sec = String(s % 60).padStart(2, "0");
  const milli = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${sec},${milli}`;
}

function cue(startSec: number, durSec: number, text: string, idx: number): string {
  return `${idx}\n${fmt(startSec * 1000)} --> ${fmt((startSec + durSec) * 1000)}\n${text}`;
}

/** 3-minute synthetic lesson: plain intro, strong hook segment, sparse outro. */
function sampleSrt(): string {
  const blocks: string[] = [];
  let idx = 1;
  // 0–50s: plain statements, no hooks/numbers/questions
  for (let t = 0; t < 50; t += 5) {
    blocks.push(cue(t, 4, "This part explains the background of the topic today.", idx++));
  }
  // 50–100s: question + numbers + hook phrases + exclamation, dense speech
  const strong: Array<[number, string]> = [
    [50, "Have you ever wondered why 73 percent of beginners fail?"],
    [55, "Stop doing this one mistake with your practice routine every day."],
    [60, "The truth is small daily steps beat weekend marathons by 4 to 1."],
    [65, "Here are 3 steps you can copy in the next ten minutes today!"],
    [70, "Step one takes 25 minutes and needs nothing but a notebook."],
    [75, "Step two builds on step one without any extra cost at all."],
    [80, "Step three is where most people quit, so listen carefully now."],
    [85, "Try it for 14 days and measure your own progress honestly."],
    [90, "You will feel the difference before the second week ends."],
    [95, "That is the whole method, nothing hidden and nothing fancy."],
  ];
  for (const [t, text] of strong) blocks.push(cue(t, 4, text, idx++));
  // 100–120s: sparse cues with long pauses
  blocks.push(cue(105, 3, "So yeah.", idx++));
  blocks.push(cue(115, 3, "That is all.", idx++));
  return blocks.join("\n\n");
}

describe("parseSrt", () => {
  it("parses a standard SRT block", () => {
    const cues = parseSrt(cue(1, 2, "Hello world.", 1));
    expect(cues).toHaveLength(1);
    expect(cues[0].startMs).toBe(1000);
    expect(cues[0].endMs).toBe(3000);
    expect(cues[0].text).toBe("Hello world.");
  });

  it("handles CRLF line endings and dot milliseconds", () => {
    const input = "1\r\n00:00:01.000 --> 00:00:02.500\r\nHi there.\r\n";
    const cues = parseSrt(input);
    expect(cues).toHaveLength(1);
    expect(cues[0].endMs).toBe(2500);
  });

  it("parses blocks without an index line and strips HTML tags", () => {
    const cues = parseSrt("00:00:01,000 --> 00:00:02,000\n<i>Hello</i> <b>world</b>");
    expect(cues).toHaveLength(1);
    expect(cues[0].text).toBe("Hello world");
  });

  it("skips blocks without valid timestamps and joins multi-line text", () => {
    const input = [
      "Just some prose without timing.",
      "",
      "1\n00:00:01,000 --> 00:00:03,000\nFirst line\nsecond line",
    ].join("\n");
    const cues = parseSrt(input);
    expect(cues).toHaveLength(1);
    expect(cues[0].text).toBe("First line second line");
  });

  it("returns an empty array for empty input", () => {
    expect(parseSrt("").length).toBe(0);
    expect(parseSrt("   \n\n  ").length).toBe(0);
  });
});

describe("planShortformClips", () => {
  it("returns no candidates for no cues", () => {
    expect(planShortformClips([])).toEqual([]);
    expect(planShortformClips(parseSrt(""))).toEqual([]);
  });

  it("ranks the hook segment as the top candidate", () => {
    const clips = planShortformClips(parseSrt(sampleSrt()));
    expect(clips.length).toBeGreaterThan(0);
    const best = [...clips].sort((a, b) => b.score - a.score)[0];
    expect(best.reasons).toContain("contains direct question(s)");
    expect(best.reasons).toContain("includes specific numbers or stats");
    expect(best.reasons).toContain("contains hook phrase(s)");
    expect(best.excerpt).toContain("Stop doing this one mistake");
    expect(best.score).toBeGreaterThan(50);
  });

  it("never overlaps candidates and respects duration bounds", () => {
    const clips = planShortformClips(parseSrt(sampleSrt()));
    for (const clip of clips) {
      expect(clip.durationSec).toBeGreaterThanOrEqual(20);
      expect(clip.durationSec).toBeLessThanOrEqual(90);
    }
    const sorted = [...clips].sort((a, b) => a.startMs - b.startMs);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].startMs).toBeGreaterThanOrEqual(sorted[i - 1].endMs);
    }
  });

  it("respects maxClips and custom duration bounds", () => {
    const cues = parseSrt(sampleSrt());
    const limited = planShortformClips(cues, { maxClips: 1 });
    expect(limited).toHaveLength(1);
    const short = planShortformClips(cues, {
      minDurationSec: 10,
      maxDurationSec: 30,
      maxClips: 3,
    });
    for (const clip of short) {
      expect(clip.durationSec).toBeGreaterThanOrEqual(10);
      expect(clip.durationSec).toBeLessThanOrEqual(30);
    }
  });

  it("is deterministic for identical input", () => {
    const cuesA = parseSrt(sampleSrt());
    const cuesB = parseSrt(sampleSrt());
    expect(planShortformClips(cuesA)).toEqual(planShortformClips(cuesB));
  });

  it("penalises windows dominated by sparse pauses", () => {
    const sparse: SrtCue[] = [
      { index: 1, startMs: 0, endMs: 3000, text: "So yeah." },
      { index: 2, startMs: 20000, endMs: 23000, text: "That is all folks." },
    ];
    const clips = planShortformClips(sparse, { minDurationSec: 20, maxDurationSec: 30 });
    expect(clips).toHaveLength(1);
    expect(clips[0].reasons).toContain("long pauses inside the clip");
    expect(clips[0].score).toBeLessThan(20);
  });
});
