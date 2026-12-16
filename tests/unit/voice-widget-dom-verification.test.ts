// @vitest-environment jsdom
/**
 * Section 6 Independent Verification — Browser Voice Widget DOM/API Flow & Broker Audit
 * =====================================================================================
 * Tests `LiveSupportWidget` rendered inside a real JSDOM React tree wired to the genuine
 * `POST /api/v1/public/ai-representative` route handler and SQLite database.
 *
 * Honest Environment Boundary Note:
 *   This Linux container has no physical audio hardware, ALSA/PulseAudio device, or
 *   installed Chromium/Firefox binary (`chrome-headless-shell` not cached in `.cache`).
 *   Therefore:
 *     - Consent gating, `webkitSpeechRecognition` start/stop (`bn-BD` & `en-US`),
 *       transcript-to-captions rendering, `speechSynthesis.speak` (`bn-BD` & `en-US`),
 *       barge-in interruption (`speechSynthesis.cancel`), and session revocation
 *       (`end_session` -> DB `status = "revoked"`) are verified in JSDOM + real route handler.
 *     - Physical acoustic microphone capture, browser permission dialog UX, real LiveKit
 *       WebRTC RTP media packets, and LiveAvatar lip-synced video rendering are NOT claimed
 *       as verified here and are recorded honestly in the Final Matrix.
 */

import React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NextRequest } from "next/server";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

describe("Section 6: Browser Voice DOM/State Lifecycle, Barge-In, Captions, Consent & Session Termination", () => {
  let tempDir = "";
  let dbFile = "";

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "alaminn-voice-dom-verify-"));
    dbFile = join(tempDir, "voice-dom.sqlite");
    process.env.DATABASE_URL = `file:${dbFile}`;
    process.env.AUTH_SECRET = "voice-dom-verify-secret-2026";
    execFileSync("node", [resolve(process.cwd(), "scripts/apply-sqlite-migrations.mjs"), dbFile], {
      stdio: "pipe",
    });

    const { ingestKnowledgeSource } = await import("@/lib/personal-intelligence/knowledge-library");
    await ingestKnowledgeSource({
      userId: null,
      collection: "public",
      sourceType: "markdown",
      title: "UK Scholarship Overview",
      sourceUri: "https://alaminn.info/higher-study/uk-overview",
      content: "Chevening and Commonwealth scholarships support Bangladeshi Masters and PhD students in the UK.",
    });
  }, 30_000);

  afterAll(async () => {
    cleanup();
    const { db } = await import("@/lib/db");
    await db.$disconnect();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it("enforces mic consent, recognizes Bangla/English/Mixed speech events, renders captions, speaks responses, cancels on barge-in, and revokes session on End", async () => {
    const { POST } = await import("@/app/api/v1/public/ai-representative/route");
    const { LiveSupportWidget } = await import("@/components/site/live-support-widget");
    const { db } = await import("@/lib/db");

    // Route `window.fetch` for `/api/v1/public/ai-representative` directly to the real Next.js route handler
    // with a minimal browser-equivalent cookie jar so HttpOnly visitor ownership cookies round-trip.
    const origFetch = globalThis.fetch;
    const cookieJar = new Map<string, string>();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (urlStr.startsWith("/api/v1/public/ai-representative")) {
        const hdrs = new Headers(init?.headers as HeadersInit | undefined);
        if (cookieJar.size > 0 && !hdrs.has("cookie")) {
          hdrs.set("cookie", [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; "));
        }
        const req = new NextRequest(`http://127.0.0.1:3000${urlStr}`, {
          method: init?.method || "GET",
          headers: hdrs,
          body: init?.body as BodyInit | null | undefined,
        });
        const res = await POST(req);
        const setCookie = res.headers.get("set-cookie");
        if (setCookie) {
          const [pair] = setCookie.split(";");
          const eq = pair.indexOf("=");
          if (eq > 0) cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
        }
        return res;
      }
      return origFetch(input, init);
    }) as typeof fetch;

    // Instrument Web Speech APIs in JSDOM
    const spokenUtterances: Array<{ text: string; lang: string }> = [];
    let cancelCalls = 0;
    const startedRecognitions: Array<{
      lang: string;
      emitTranscript: (t: string) => void;
      stopped: boolean;
    }> = [];

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (utter: { text: string; lang: string }) => {
          spokenUtterances.push({ text: utter.text, lang: utter.lang });
        },
        cancel: () => {
          cancelCalls += 1;
        },
      },
    });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      text: string;
      lang = "en-US";
      constructor(t: string) {
        this.text = t;
      }
    };
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = class {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      onresult: ((ev: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      private recRecord = {
        lang: "en-US",
        stopped: false,
        emitTranscript: (transcript: string) => {
          this.onresult?.({ results: [[{ transcript }]] });
          this.onend?.();
        },
      };
      start() {
        this.recRecord.lang = this.lang;
        startedRecognitions.push(this.recRecord);
      }
      stop() {
        this.recRecord.stopped = true;
        this.onend?.();
      }
    };
    Element.prototype.scrollIntoView = () => {};

    try {
      const ui = render(React.createElement(LiveSupportWidget));

      // Open floating widget
      const openBtn = ui.getByRole("button", { name: /Open Alamin AI Representative/i });
      fireEvent.click(openBtn);

      // 1. Attempt clicking Mic BEFORE consent -> blocked with alert
      const micBtn = ui.getByRole("button", { name: /Speak in Bangla or English/i });
      fireEvent.click(micBtn);
      const alertBox = await ui.findByRole("alert");
      expect(alertBox.textContent).toMatch(/consent/i);
      expect(startedRecognitions.length).toBe(0);

      // 2. Check explicit microphone consent checkbox
      const consentCheckbox = ui.getByRole("checkbox");
      fireEvent.click(consentCheckbox);

      // 3. Switch language selector to Bangla (`bn`) and start speaking
      const langSelect = ui.getByLabelText("Language preference");
      fireEvent.change(langSelect, { target: { value: "bn" } });

      fireEvent.click(micBtn);
      await waitFor(() => {
        expect(startedRecognitions.length).toBe(1);
      });
      expect(startedRecognitions[0].lang).toBe("bn-BD");

      // Emit Bangla speech transcript -> verify caption appears + Bangla TTS fires
      startedRecognitions[0].emitTranscript("যুক্তরাজ্যে বৃত্তির তথ্য দিন");
      await waitFor(() => {
        expect(spokenUtterances.length).toBeGreaterThanOrEqual(1);
      }, { timeout: 12_000 });
      expect(spokenUtterances[0].lang).toBe("bn-BD");
      expect(ui.container.textContent).toContain("যুক্তরাজ্যে বৃত্তির তথ্য দিন");
      expect(ui.container.textContent).toContain("এআই প্রতিনিধি বিজ্ঞপ্তি");

      // 4. Switch to English (`en`), trigger barge-in (`speechSynthesis.cancel`) and English/mixed turn
      const cancelBeforeBargeIn = cancelCalls;
      fireEvent.change(langSelect, { target: { value: "en" } });
      const micBtnAgain = ui.getByRole("button", { name: /Speak in Bangla or English/i });
      fireEvent.click(micBtnAgain);
      expect(cancelCalls).toBeGreaterThan(cancelBeforeBargeIn);
      await waitFor(() => {
        expect(startedRecognitions.length).toBe(2);
      });
      expect(startedRecognitions[1].lang).toBe("en-US");

      startedRecognitions[1].emitTranscript("Tell me about Chevening scholarships in the UK");
      await waitFor(() => {
        expect(spokenUtterances.length).toBeGreaterThanOrEqual(2);
      }, { timeout: 12_000 });
      expect(spokenUtterances[spokenUtterances.length - 1].lang).toBe("en-US");
      expect(ui.container.textContent).toContain("Chevening");

      // 5. Terminate session via End button -> verify DB row transitions to `status = "revoked"`
      const endBtn = ui.getByTitle(/End voice\/avatar session/i);
      fireEvent.click(endBtn);
      await waitFor(async () => {
        const revokedCount = await db.voiceAvatarSession.count({ where: { status: "revoked" } });
        expect(revokedCount).toBeGreaterThanOrEqual(1);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  }, 25_000);
});
