"use client";

/**
 * PublicChat — live visitor chat for /alamin-ai. Talks to
 * POST /api/alamin-ai/chat (existing provider router, rate-limited,
 * injection-guarded). Voice in via SpeechRecognition where available,
 * voice out via speechSynthesis when enabled. Human-consultation intent
 * prompts for an email so the backend can record a real Inquiry lead.
 */
import { useCallback, useRef, useState } from "react";
import AloHuman, { type AloHumanState } from "./AloHuman";
import {
  BANGLA_GREETING,
  BANGLA_SUGGESTIONS,
  detectLanguage,
  pickVoiceForLanguage,
  speechLangFor,
  type AssistantLanguage,
} from "@/lib/alamin-ai/language";

type Msg = { role: "user" | "assistant"; content: string; time: string };

const SUGGESTIONS = [
  "What is ALO AI?",
  "What services are available?",
  "Can ALO AI automate my business?",
  "Does ALO AI have a desktop application?",
  "How can I get started?",
  "Can I speak to a human?",
];

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function PublicChat() {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      content:
        "Hello, I'm the Alaminn.info AI representative. Ask me about our services, automation, or apps — or say “talk to a human” and I'll record a consultation request.",
      time: nowTime(),
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [humanState, setHumanState] = useState<AloHumanState>("idle");
  const [speakOn, setSpeakOn] = useState(true);
  const [lang, setLang] = useState<AssistantLanguage>("en");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadPending, setLeadPending] = useState<string | null>(null);
  const [meta, setMeta] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const visitorRef = useRef<string>(
    (() => {
      const c = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
      if (c && typeof c.randomUUID === "function") return c.randomUUID().slice(0, 32);
      if (c && typeof c.getRandomValues === "function") {
        const bytes = new Uint8Array(12);
        c.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      }
      return "";
    })(),
  );

  const speak = useCallback(
    (text: string) => {
      if (!speakOn || !("speechSynthesis" in window)) return;
      const clean = text
        .replace(/[*#_`>|[\]()]/g, " ")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!clean) return;

      const u = new SpeechSynthesisUtterance(clean.slice(0, 600));
      // Speak Bangla replies in Bangla even if the toggle is EN (auto-detect).
      const replyLang: AssistantLanguage = detectLanguage(clean) === "bn" ? "bn" : lang;
      u.lang = speechLangFor(replyLang);
      const voice = pickVoiceForLanguage(window.speechSynthesis.getVoices(), replyLang);
      if (voice) u.voice = voice as SpeechSynthesisVoice;

      // Natural speech cadence & pitch tuning
      u.rate = replyLang === "bn" ? 0.95 : 1.0;
      u.pitch = 1.05;

      setHumanState("speaking");
      u.onend = () => setHumanState("idle");
      u.onerror = () => setHumanState("idle");
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    },
    [speakOn, lang],
  );

  const send = useCallback(
    async (rawText: string, emailOverride?: string) => {
      const text = rawText.trim();
      if (!text || busy) return;
      setMessages((m) => [...m, { role: "user", content: text, time: nowTime() }]);
      setInput("");
      setBusy(true);
      setHumanState("thinking");
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await fetch("/api/alamin-ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            visitorId: visitorRef.current,
            // Server-side conversation: ownership comes from the HttpOnly cookie;
            // the server only trusts history it stored itself.
            ...(conversationId ? { conversationId } : {}),
            ...(emailOverride ? { leadEmail: emailOverride } : {}),
          }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (data.error) {
          setMessages((m) => [...m, { role: "assistant", content: `Sorry — ${data.error}`, time: nowTime() }]);
          setHumanState("idle");
          return;
        }
        setMessages((m) => [...m, { role: "assistant", content: data.reply, time: nowTime() }]);
        if (data.conversationId) setConversationId(data.conversationId);
        setMeta(
          `via ${data.providerName || "ALO AI"}${data.modelUsed ? " · " + data.modelUsed : ""}${
            data.leadReference ? ` · consultation ${data.leadReference} recorded` : ""
          }`,
        );
        if (data.leadIntent && !data.leadReference) setLeadPending(text);
        speak(data.reply);
        if (!speakOn) setHumanState("idle");
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setMessages((m) => [
            ...m,
            { role: "assistant", content: "Connection problem — please try again in a moment.", time: nowTime() },
          ]);
        }
        setHumanState("idle");
      } finally {
        setBusy(false);
        abortRef.current = null;
      }
    },
    [busy, conversationId, speak, speakOn],
  );

  const recognitionRef = useRef<any>(null);
  const [isListening, setIsListening] = useState(false);

  const toggleMic = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      setHumanState("idle");
      return;
    }

    const SR =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;
    if (!SR) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: "Voice input isn't supported in this browser — please type your question.", time: nowTime() },
      ]);
      return;
    }
    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = speechLangFor(lang);
    rec.continuous = false;
    rec.interimResults = false;
    setHumanState("listening");
    setIsListening(true);

    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      setIsListening(false);
      if (transcript) void send(transcript);
    };
    rec.onend = () => {
      setIsListening(false);
      setHumanState((s) => (s === "listening" ? "idle" : s));
    };
    rec.onerror = () => {
      setIsListening(false);
      setHumanState("idle");
    };
    try {
      rec.start();
    } catch {
      setIsListening(false);
      setHumanState("idle");
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-6">
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div>
          <AloHuman state={humanState} />
          <p className="mt-1 text-center text-sm text-slate-400">
            ALO AI is <span className="font-semibold text-cyan-300">{humanState}</span>
          </p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSpeakOn((v) => !v);
                if (speakOn && "speechSynthesis" in window) window.speechSynthesis.cancel();
              }}
              className="rounded-lg border border-cyan-500/40 px-3 py-1.5 text-xs text-cyan-300 hover:bg-cyan-500/10"
            >
              Voice replies: {speakOn ? "ON" : "OFF"}
            </button>
            <span className="inline-flex overflow-hidden rounded-lg border border-slate-600 text-xs">
              <button
                type="button"
                onClick={() => setLang("en")}
                aria-pressed={lang === "en"}
                className={lang === "en" ? "bg-cyan-500 px-3 py-1.5 font-medium text-black" : "px-3 py-1.5 text-slate-300"}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => {
                  setLang("bn");
                  setMessages((m) => [...m, { role: "assistant", content: BANGLA_GREETING, time: nowTime() }]);
                }}
                aria-pressed={lang === "bn"}
                className={lang === "bn" ? "bg-cyan-500 px-3 py-1.5 font-medium text-black" : "px-3 py-1.5 text-slate-300"}
              >
                বাংলা
              </button>
            </span>
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                if ("speechSynthesis" in window) window.speechSynthesis.cancel();
                setHumanState("idle");
              }}
              className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
            >
              Stop
            </button>
            <button
              type="button"
              onClick={() => {
                setConversationId(null);
                setLeadPending(null);
                setMeta("");
                setMessages([
                  {
                    role: "assistant",
                    content:
                      "Hello, I'm the Alaminn.info AI representative. Ask me about our services, automation, or apps — or say “talk to a human” and I'll record a consultation request.",
                    time: nowTime(),
                  },
                ]);
              }}
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              New chat
            </button>
          </div>
        </div>

        <div className="flex flex-col">
          <h2 className="text-xl font-semibold text-white">Talk to ALO AI — live</h2>
          <p className="mt-1 text-sm text-slate-400">
            Real backend answers via the configured model router. Public assistant — it never shares
            credentials, keys or private data.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(lang === "bn" ? BANGLA_SUGGESTIONS : SUGGESTIONS).map((q) => (
              <button
                key={q}
                type="button"
                disabled={busy}
                onClick={() => void send(q)}
                className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="mt-4 flex max-h-[420px] min-h-[260px] flex-col gap-2 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            {messages.map((m, i) => (
              <div
                key={i}
                className={
                  m.role === "user"
                    ? "max-w-[85%] self-end whitespace-pre-wrap rounded-2xl rounded-br-sm bg-cyan-500/90 px-3 py-2 text-sm text-white"
                    : "max-w-[85%] self-start whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
                }
              >
                {m.content}
                <span className="mt-1 block text-[10px] opacity-60">{m.time}</span>
              </div>
            ))}
            {busy && <p className="text-sm text-cyan-300">ALO AI is thinking…</p>}
          </div>

          {leadPending && (
            <form
              className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                const original = leadPending;
                setLeadPending(null);
                void send(original, leadEmail.trim() || undefined);
              }}
            >
              <p className="text-sm text-amber-200">
                Want a human to follow up? Leave your email and we&apos;ll record the consultation
                request — you&apos;ll get a reference only after the backend saves it.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  type="email"
                  required
                  value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <button type="submit" className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-black">
                  Record request
                </button>
                <button
                  type="button"
                  onClick={() => setLeadPending(null)}
                  className="rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-300"
                >
                  Skip
                </button>
              </div>
            </form>
          )}

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <button
              type="button"
              onClick={toggleMic}
              title={
                isListening
                  ? "Listening... Click to stop"
                  : lang === "bn"
                    ? "বাংলায় লাইভ বলুন (bn-BD)"
                    : "Speak your question live (en-US)"
              }
              aria-label="Speak your question"
              className={`rounded-lg border px-3 py-2 transition-all ${
                isListening
                  ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-300"
                  : "border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
              }`}
            >
              {isListening ? "🔴 শুনছি..." : "🎤"}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                lang === "bn"
                  ? "ALO AI-কে বাংলায় প্রশ্ন করুন… (microphone-এ বাংলায় বলুন)"
                  : "Ask about ALO AI services, automation, apps…"
              }
              maxLength={4000}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500"
            />
            <button type="submit" disabled={busy} className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-black disabled:opacity-50">
              {busy ? "Sending…" : "Send"}
            </button>
          </form>
          {meta && <p className="mt-2 text-xs text-slate-500">{meta}</p>}
        </div>
      </div>
    </section>
  );
}
