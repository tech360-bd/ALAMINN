"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  MessageCircle,
  X,
  Send,
  Headphones,
  Bot,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Video,
  ShieldCheck,
  ExternalLink,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Message = {
  id: string;
  sender: string;
  senderName: string;
  body: string;
  createdAt: string;
};

type Stored = { id: string; token: string };

type PublicAiTurn = {
  id: string;
  role: "visitor" | "ai_rep";
  text: string;
  citations?: Array<{
    citationId: string;
    title: string;
    citationLabel: string;
    sourceUri: string;
  }>;
  handoffActions?: Array<{ label: string; href: string }>;
};

type ActiveVoiceSession = {
  sessionId: string;
  mode: string;
  transportProvider: string;
  avatarProvider: string;
  providerBlockerNote: string | null;
  expiresAt: string;
};

type BrowserSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const KEY = "alaminn-support-conversation";

/**
 * Unified Public Website Support & Virtual AI Representative Widget (Section 2A)
 * - Mode 1 (`human`): Existing ALAMINN human live support inbox (`POST /api/v1/support`) — 100% preserved.
 * - Mode 2 (`ai`): Public Virtual AI Representative (`POST /api/v1/public/ai-representative`):
 *     * Clearly discloses AI Representative identity (never impersonates Al Aminn).
 *     * Restricted strictly to approved `public` Knowledge Collections with citations.
 *     * Supports Bangla (`বাংলা`), English (`en`), and mixed speech + barge-in TTS interruption.
 *     * Explicit microphone & ephemeral audio consent before starting Voice / Avatar Sandbox sessions.
 */
export function LiveSupportWidget({ obscured = false }: { obscured?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"human" | "ai">("ai");
  const [stored, setStored] = useState<Stored | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.id === "string" && /^[a-f0-9]{64}$/.test(parsed.token)) {
          return parsed as Stored;
        }
      }
    } catch {
      /* Storage may be disabled */
    }
    return null;
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState("open");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Public AI Representative state
  const [langPref, setLangPref] = useState<"bn-en" | "bn" | "en">("bn-en");
  const [micConsent, setMicConsent] = useState(false);
  const [spokenReplyEnabled, setSpokenReplyEnabled] = useState(true);
  const [listeningMic, setListeningMic] = useState(false);
  const [voiceSession, setVoiceSession] = useState<ActiveVoiceSession | null>(null);
  const [aiTurns, setAiTurns] = useState<PublicAiTurn[]>([
    {
      id: "welcome-rep",
      role: "ai_rep",
      text: "AI Representative Notice: I am Al Aminn's automated AI representative (not the human owner). Ask me in Bangla or English about overseas education, universities, scholarships, IELTS, PhD research, AI engineering, or published ALAMINN projects.",
    },
  ]);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !stored || mode !== "human") return;
    let active = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/v1/support/${stored.id}`, {
          headers: { Authorization: `Bearer ${stored.token}` },
          cache: "no-store",
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || "Could not load messages.");
        if (active) {
          setMessages(j.data.messages);
          setStatus(j.data.status);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Connection unavailable.");
      }
    };
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, stored, mode]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages.length, aiTurns.length]);

  const interruptSpokenOutput = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  const speakResponse = (text: string, lang: "bn" | "en") => {
    if (!spokenReplyEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    window.speechSynthesis.cancel(); // Barge-in / duplicate-audio prevention
    const clean = text.replace(/[*#_`[\]()]/g, " ").slice(0, 420);
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = lang === "bn" ? "bn-BD" : "en-US";
    window.speechSynthesis.speak(utter);
  };

  const startVoiceOrAvatarSession = async (requestedMode: "voice_only" | "avatar_sandbox") => {
    setError("");
    if (!micConsent) {
      setError("Please check the microphone & ephemeral audio consent box first.");
      return;
    }
    try {
      const resp = await fetch("/api/v1/public/ai-representative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          requestedMode,
          languagePref: langPref,
          micConsentVerified: true,
          consentNote: "Visitor verified microphone consent in public widget (ephemeral, no raw audio stored).",
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.message || "Unable to start voice session.");
      setVoiceSession(json.data.session);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Session startup failed.");
    }
  };

  const endVoiceOrAvatarSession = async () => {
    interruptSpokenOutput();
    recognitionRef.current?.stop();
    setListeningMic(false);
    if (!voiceSession) return;
    const sid = voiceSession.sessionId;
    setVoiceSession(null);
    await fetch("/api/v1/public/ai-representative", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "end_session", sessionId: sid }),
    }).catch(() => {});
  };

  const toggleMicrophoneSpeech = async () => {
    setError("");
    // Barge-in: speaking immediately stops any active TTS playback
    interruptSpokenOutput();

    if (listeningMic) {
      recognitionRef.current?.stop();
      setListeningMic(false);
      return;
    }
    if (!micConsent) {
      setError("Please check microphone permission consent before speaking.");
      return;
    }
    if (!voiceSession) {
      await startVoiceOrAvatarSession("voice_only");
    }

    const SpeechCtor =
      typeof window !== "undefined"
        ? ((window as unknown as { SpeechRecognition?: new () => BrowserSpeechRecognition })
            .SpeechRecognition ??
          (window as unknown as { webkitSpeechRecognition?: new () => BrowserSpeechRecognition })
            .webkitSpeechRecognition)
        : undefined;

    if (!SpeechCtor) {
      setError("Your browser does not expose Web Speech STT; type your question below and spoken responses will still play.");
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = langPref === "bn" ? "bn-BD" : "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || "";
      if (transcript) {
        setInput(transcript);
        void submitAiMessage(transcript);
      }
    };
    rec.onerror = () => setListeningMic(false);
    rec.onend = () => setListeningMic(false);
    recognitionRef.current = rec;
    setListeningMic(true);
    rec.start();
  };

  const submitAiMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    interruptSpokenOutput();
    setBusy(true);
    setError("");
    setAiTurns((prev) => [
      ...prev,
      { id: `v-${Date.now()}`, role: "visitor", text: trimmed },
    ]);
    try {
      const r = await fetch("/api/v1/public/ai-representative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "chat",
          message: trimmed,
          languagePref: langPref,
        }),
      });
      const j = await r.json();
      if (!r.ok) {
        throw new Error(j.message || "AI Representative is temporarily unavailable.");
      }
      const d = j.data;
      setAiTurns((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: "ai_rep",
          text: d.reply,
          citations: d.citations,
          handoffActions: d.handoffActions,
        },
      ]);
      if (voiceSession || spokenReplyEnabled) {
        speakResponse(d.reply, d.languageDetected === "bn" ? "bn" : "en");
      }
      setInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach AI Representative.");
    } finally {
      setBusy(false);
    }
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    if (mode === "ai") {
      await submitAiMessage(input);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!stored) {
        const r = await fetch("/api/v1/support", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, message: input }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || "Support is unavailable.");
        setStored(j.data);
        try {
          sessionStorage.setItem(KEY, JSON.stringify(j.data));
        } catch {
          /* conversation remains in memory */
        }
      } else {
        const r = await fetch(`/api/v1/support/${stored.id}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${stored.token}`,
          },
          body: JSON.stringify({ message: input }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || "Message not delivered.");
        const updated = await fetch(`/api/v1/support/${stored.id}`, {
          headers: { Authorization: `Bearer ${stored.token}` },
        });
        const data = await updated.json();
        if (updated.ok) {
          setMessages(data.data.messages);
          setStatus(data.data.status);
        }
      }
      setInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (pathname?.startsWith("/admin")) return null;

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        aria-label={open ? "Close AI Representative & Support" : "Open Alamin AI Representative & Support"}
        aria-expanded={open}
        data-site-chrome
        className={`fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-blue-700 text-white shadow-lg hover:bg-blue-800 transition-all hover:scale-105 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
          obscured && !open ? "pointer-events-none invisible opacity-0" : ""
        }`}
      >
        {open ? <X className="size-6" /> : <MessageCircle className="size-6" />}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Al Aminn AI Representative and Live Support"
          className="fixed bottom-24 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] max-w-md h-[min(660px,80vh)] rounded-2xl border bg-background shadow-2xl flex flex-col overflow-hidden"
        >
          <header className="bg-[#0b2344] text-white p-3.5 space-y-2.5">
            <div className="flex justify-between items-start gap-2">
              <div className="flex gap-2.5 items-center">
                <div className="size-9 rounded-full bg-cyan-400/20 border border-cyan-300/40 grid place-items-center">
                  {mode === "ai" ? <Bot className="size-4 text-cyan-300" /> : <Headphones className="size-4" />}
                </div>
                <div>
                  <h2 className="font-semibold text-sm flex items-center gap-1.5">
                    {mode === "ai" ? "Alamin AI Representative" : "Al Aminn Human Support"}
                  </h2>
                  <p className="text-[11px] text-blue-200">
                    {mode === "ai"
                      ? "Automated AI Representative · Public Knowledge Only"
                      : "Direct message to human support inbox"}
                  </p>
                </div>
              </div>

              {mode === "ai" && (
                <select
                  aria-label="Language preference"
                  value={langPref}
                  onChange={(e) => setLangPref(e.target.value as "bn-en" | "bn" | "en")}
                  className="rounded bg-white/10 border border-white/20 px-2 py-1 text-[11px] text-white"
                >
                  <option value="bn-en" className="text-slate-900">BN + EN</option>
                  <option value="bn" className="text-slate-900">বাংলা</option>
                  <option value="en" className="text-slate-900">English</option>
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setMode("ai")}
                  className={`text-xs px-2.5 py-1 rounded-md flex items-center gap-1 font-medium ${
                    mode === "ai" ? "bg-white text-blue-950" : "bg-white/10 text-white"
                  }`}
                >
                  <Bot className="size-3" />
                  AI Representative
                </button>
                <button
                  type="button"
                  onClick={() => {
                    interruptSpokenOutput();
                    setMode("human");
                  }}
                  className={`text-xs px-2.5 py-1 rounded-md font-medium ${
                    mode === "human" ? "bg-white text-blue-950" : "bg-white/10 text-white"
                  }`}
                >
                  Human Handoff
                </button>
              </div>

              {mode === "ai" && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !spokenReplyEnabled;
                      setSpokenReplyEnabled(next);
                      if (!next) interruptSpokenOutput();
                    }}
                    title="Toggle spoken responses"
                    className="rounded bg-white/10 p-1.5 hover:bg-white/20"
                  >
                    {spokenReplyEnabled ? (
                      <Volume2 className="size-3.5 text-emerald-300" />
                    ) : (
                      <VolumeX className="size-3.5 text-slate-300" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void startVoiceOrAvatarSession("avatar_sandbox")}
                    title="Start Virtual Avatar Sandbox Session"
                    className="rounded bg-white/10 px-2 py-1 text-[11px] flex items-center gap-1 hover:bg-white/20"
                  >
                    <Video className="size-3 text-cyan-300" />
                    Avatar
                  </button>
                  {voiceSession && (
                    <button
                      type="button"
                      onClick={() => void endVoiceOrAvatarSession()}
                      title="End voice/avatar session & revoke consent"
                      className="rounded bg-rose-600 px-2 py-1 text-[11px] flex items-center gap-1"
                    >
                      <Square className="size-2.5" />
                      End
                    </button>
                  )}
                </div>
              )}
            </div>
          </header>

          {/* Voice / Avatar Session & Consent Strip */}
          {mode === "ai" && (
            <div className="border-b bg-muted/50 px-3 py-2 space-y-1 text-[11px]">
              <label className="flex items-start gap-2 cursor-pointer text-muted-foreground">
                <input
                  type="checkbox"
                  checked={micConsent}
                  onChange={(e) => setMicConsent(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Mic &amp; Voice Consent: Audio is processed ephemerally for speech recognition only; raw audio is not stored by default.
                </span>
              </label>
              {voiceSession && (
                <div className="rounded bg-blue-950/10 dark:bg-blue-900/30 border border-blue-500/30 px-2 py-1 text-[10px] space-y-0.5">
                  <div className="font-semibold flex items-center gap-1 text-blue-800 dark:text-cyan-300">
                    <ShieldCheck className="size-3" />
                    Session Active: mode={voiceSession.mode} · transport={voiceSession.transportProvider}
                  </div>
                  {voiceSession.providerBlockerNote && (
                    <div className="text-muted-foreground">{voiceSession.providerBlockerNote}</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Conversation Stream */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-muted/20">
            {mode === "ai" ? (
              aiTurns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    turn.role === "visitor"
                      ? "ml-auto max-w-[86%] bg-blue-700 text-white"
                      : "bg-background border space-y-2"
                  }`}
                >
                  <div>{turn.text}</div>
                  {turn.citations && turn.citations.length > 0 && (
                    <div className="pt-2 border-t space-y-1">
                      <div className="font-semibold text-[10px] uppercase tracking-wide text-muted-foreground">
                        Verified Public Sources:
                      </div>
                      {turn.citations.map((c) => (
                        <a
                          key={c.citationId}
                          href={c.sourceUri || "/higher-study"}
                          className="flex items-center gap-1 text-[11px] text-blue-700 dark:text-cyan-400 hover:underline"
                        >
                          <ExternalLink className="size-3 shrink-0" />
                          <span>{c.citationLabel}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {turn.handoffActions && turn.handoffActions.length > 0 && (
                    <div className="pt-1.5 flex flex-wrap gap-1.5">
                      {turn.handoffActions.map((act, idx) => (
                        <a
                          key={idx}
                          href={act.href}
                          className="rounded-md border bg-muted/60 px-2 py-1 text-[11px] font-medium hover:bg-muted"
                        >
                          {act.label}
                        </a>
                      ))}
                      <button
                        type="button"
                        onClick={() => setMode("human")}
                        className="rounded-md border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-[11px] font-medium text-blue-800 dark:text-cyan-300"
                      >
                        Message Human Support
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : stored ? (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[88%] rounded-xl p-3 text-sm whitespace-pre-wrap break-words ${
                    m.sender === "visitor" ? "ml-auto bg-blue-700 text-white" : "bg-background border"
                  }`}
                >
                  <p
                    className={`text-label mb-1 ${
                      m.sender === "visitor" ? "text-blue-200" : "text-muted-foreground"
                    }`}
                  >
                    {m.senderName}
                  </p>
                  {m.body}
                </div>
              ))
            ) : (
              <div className="rounded-xl bg-background border p-3 text-xs leading-relaxed">
                Hello! Leave a message for Al Aminn&apos;s human team. Please don&apos;t include passwords or confidential credentials.
              </div>
            )}

            {status === "resolved" && mode === "human" && (
              <div className="text-center text-xs text-muted-foreground py-3">
                This conversation is resolved.
                <button
                  className="block mx-auto mt-2 text-blue-700 underline"
                  onClick={() => {
                    setStored(null);
                    setMessages([]);
                    setStatus("open");
                    try {
                      sessionStorage.removeItem(KEY);
                    } catch {
                      /* optional storage */
                    }
                  }}
                >
                  Start a new conversation
                </button>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="text-xs text-red-700 bg-red-50 dark:bg-red-950 dark:text-red-200 rounded p-2"
              >
                {error}
              </p>
            )}
            <div ref={bottom} />
          </div>

          <form onSubmit={send} className="p-3 border-t space-y-2">
            {mode === "human" && !stored && (
              <>
                <Input
                  aria-label="Your name"
                  placeholder="Your name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <Input
                  aria-label="Your email, optional"
                  type="email"
                  placeholder="Email (optional, for follow-up)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </>
            )}

            <div className="flex gap-1.5 items-end">
              {mode === "ai" && (
                <Button
                  type="button"
                  size="icon"
                  variant={listeningMic ? "default" : "outline"}
                  aria-label={listeningMic ? "Stop speaking" : "Speak in Bangla or English"}
                  onClick={() => void toggleMicrophoneSpeech()}
                  className={listeningMic ? "bg-rose-600 hover:bg-rose-500 text-white shrink-0" : "shrink-0"}
                >
                  {listeningMic ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                </Button>
              )}
              <Textarea
                aria-label="Your message"
                rows={2}
                placeholder={
                  mode === "ai"
                    ? "Ask in বাংলা or English (universities, scholarships, IELTS, AI)..."
                    : "How can our human team help?"
                }
                required
                maxLength={1800}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="resize-none text-xs"
                disabled={mode === "human" && status === "resolved"}
              />
              <Button
                size="icon"
                type="submit"
                aria-label="Send message"
                disabled={busy || !input.trim() || (mode === "human" && status === "resolved")}
              >
                <Send className="size-4" />
              </Button>
            </div>

            <p className="text-[11px] text-muted-foreground">
              AI answers cite approved public sources and never guarantee admission/visas.{" "}
              <a href="/legal/privacy" className="underline">
                Privacy policy
              </a>
            </p>
          </form>
        </section>
      )}
    </>
  );
}
