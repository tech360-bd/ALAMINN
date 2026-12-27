"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  X,
  Mic,
  Volume2,
  VolumeX,
  RotateCcw,
  Sparkles,
  MessageSquare,
  Bot,
  ArrowRight,
  ShieldCheck,
  Send,
} from "lucide-react";
import AloHuman, { type AloHumanState } from "@/components/alamin-ai/AloHuman";
import {
  detectLanguage,
  pickVoiceForLanguage,
  speechLangFor,
  type AssistantLanguage,
} from "@/lib/alamin-ai/language";

export function FloatingVoiceAssistant() {
  const [expanded, setExpanded] = useState(false);
  const [bubbleText, setBubbleText] = useState("Can I help you?");
  const [avatarState, setAvatarState] = useState<AloHumanState>("idle");
  const [speakOn, setSpeakOn] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState<AssistantLanguage>("en");
  const [lastResponse, setLastResponse] = useState<string>(
    "Hello! I’m Alamin Assistant. How can I help you today?"
  );

  const recognitionRef = useRef<any>(null);
  const visitorIdRef = useRef<string>("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      let vid = window.localStorage.getItem("alaminn_voice_vid");
      if (!vid) {
        vid = "v-" + Math.random().toString(36).slice(2, 10);
        window.localStorage.setItem("alaminn_voice_vid", vid);
      }
      visitorIdRef.current = vid;
    }
  }, []);

  // Server-side Bangla voice (Azure Neural, see /api/v1/voice/bangla-tts). The key stays on the server.
  // Falls back to browser speech when the server voice is not configured or fails.
  const serverVoiceDownRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playBanglaServerVoice = useCallback(async (clean: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/v1/voice/bangla-tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: clean.slice(0, 800) }),
      });
      if (!res.ok) {
        if (res.status === 503) serverVoiceDownRef.current = true;
        return false;
      }
      const url = URL.createObjectURL(await res.blob());
      if (audioRef.current) {
        audioRef.current.pause();
        URL.revokeObjectURL(audioRef.current.src);
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setAvatarState("idle");
      audio.onerror = () => setAvatarState("idle");
      await audio.play();
      return true;
    } catch {
      return false;
    }
  }, []);

  const speakWithBrowser = useCallback(
    (clean: string, detectedLang: AssistantLanguage) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const u = new SpeechSynthesisUtterance(clean.slice(0, 500));
      u.lang = speechLangFor(detectedLang);
      const voice = pickVoiceForLanguage(window.speechSynthesis.getVoices(), detectedLang);
      if (voice) u.voice = voice as SpeechSynthesisVoice;

      u.rate = detectedLang === "bn" ? 0.95 : 1.0;
      u.pitch = 1.04;

      setAvatarState("speaking");
      u.onend = () => setAvatarState("idle");
      u.onerror = () => setAvatarState("idle");

      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    },
    []
  );

  // Natural Human-Like Speech Output
  const speakText = useCallback(
    (text: string) => {
      if (!speakOn || typeof window === "undefined") return;

      const clean = text
        .replace(/[*#_`>|[\]()]/g, " ")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!clean) return;

      const detectedLang: AssistantLanguage = detectLanguage(clean) === "bn" ? "bn" : lang;
      if (detectedLang === "bn" && !serverVoiceDownRef.current) {
        setAvatarState("speaking");
        void playBanglaServerVoice(clean).then((ok) => {
          if (!ok) speakWithBrowser(clean, detectedLang);
        });
        return;
      }
      speakWithBrowser(clean, detectedLang);
    },
    [speakOn, lang, playBanglaServerVoice, speakWithBrowser]
  );

  // Greeting on character expansion
  const handleToggleExpand = () => {
    if (!expanded) {
      setExpanded(true);
      const greeting =
        lang === "bn"
          ? "আমি আলামিন অ্যাসিস্ট্যান্ট বলছি। আপনাকে কিভাবে সাহায্য করতে পারি?"
          : "Hello! I’m Alamin Assistant. How can I help you today?";
      setLastResponse(greeting);
      setBubbleText(lang === "bn" ? "আপনাকে সাহায্য করতে পারি?" : "Can I help you?");
      speakText(greeting);
    } else {
      setExpanded(false);
      audioRef.current?.pause();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setAvatarState("idle");
    }
  };

  // Replay Last Voice Response
  const handleReplay = () => {
    if (lastResponse) {
      speakText(lastResponse);
    }
  };

  // Send query to server API (Server-side RAG & verified knowledge retrieval)
  const sendQuery = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || busy) return;

    setInput("");
    setBusy(true);
    setAvatarState("thinking");
    setBubbleText("Thinking...");

    try {
      const res = await fetch("/api/alamin-ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          visitorId: visitorIdRef.current,
        }),
      });

      const data = await res.json();
      const reply =
        data.reply ||
        (lang === "bn"
          ? "ধন্যবাদ। আমাদের সার্ভিস ও প্রজেক্ট সম্পর্কে যেকোনো প্রশ্ন করতে পারেন।"
          : "Thank you! I am here to help you understand ALAMINN services, AI automation, and training programs.");

      setLastResponse(reply);
      setBubbleText(reply.slice(0, 40) + "...");
      speakText(reply);
    } catch {
      const fallback =
        lang === "bn"
          ? "কানেকশনে সাময়িক সমস্যা হয়েছে। দয়া করে পুনরায় চেষ্টা করুন।"
          : "Connection interrupted. Please try again or leave an inquiry.";
      setLastResponse(fallback);
      speakText(fallback);
    } finally {
      setBusy(false);
      if (!speakOn) setAvatarState("idle");
    }
  };

  // Live Real-Time Speech Recognition (Bangla / English)
  const toggleMic = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      setAvatarState("idle");
      return;
    }

    const SR =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;

    if (!SR) {
      alert(
        lang === "bn"
          ? "আপনার ব্রাউজারে ভয়েস ইনপুট সমর্থিত নয়। অনুগ্রহ করে লিখে প্রশ্ন করুন।"
          : "Voice input isn't supported in this browser — please type your question."
      );
      return;
    }

    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = speechLangFor(lang);
    rec.continuous = false;
    rec.interimResults = false;

    setAvatarState("listening");
    setIsListening(true);
    setBubbleText(lang === "bn" ? "শুনছি..." : "Listening...");

    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      setIsListening(false);
      if (transcript) {
        void sendQuery(transcript);
      }
    };

    rec.onend = () => {
      setIsListening(false);
      setAvatarState((s) => (s === "listening" ? "idle" : s));
    };

    rec.onerror = () => {
      setIsListening(false);
      setAvatarState("idle");
      setBubbleText(lang === "bn" ? "আবার বলুন" : "Try speaking again");
    };

    try {
      rec.start();
    } catch {
      setIsListening(false);
      setAvatarState("idle");
    }
  };

  return (
    <div className="fixed bottom-5 left-5 z-50 flex flex-col items-start select-none">
      {/* Speech Bubble */}
      {!expanded && (
        <div
          onClick={handleToggleExpand}
          className="mb-2 max-w-[180px] cursor-pointer rounded-2xl border border-cyan-500/30 bg-slate-950/90 px-3 py-1.5 text-xs font-medium text-cyan-200 shadow-xl backdrop-blur transition-all hover:border-cyan-400 hover:scale-105"
        >
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 animate-ping rounded-full bg-cyan-400" />
            <span className="truncate">{bubbleText}</span>
          </div>
        </div>
      )}

      {/* Expanded Interactive Voice Modal */}
      {expanded && (
        <div className="mb-3 w-[310px] sm:w-[350px] rounded-2xl border border-cyan-500/40 bg-slate-950/95 p-4 text-white shadow-2xl backdrop-blur-md transition-all">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <h3 className="text-sm font-semibold text-cyan-300">Alamin AI Voice Assistant</h3>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSpeakOn((v) => !v)}
                title={speakOn ? "Mute Speaker" : "Unmute Speaker"}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                {speakOn ? <Volume2 className="h-4 w-4 text-cyan-400" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleReplay}
                title="Replay Voice Response"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleToggleExpand}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 3D / 2D Avatar Stage */}
          <div className="relative my-2 flex h-[160px] w-full items-center justify-center overflow-hidden rounded-xl border border-slate-800/80 bg-slate-900/50">
            <div className="scale-75 transform">
              <AloHuman state={avatarState} />
            </div>
            <div className="absolute bottom-2 left-2 rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] text-cyan-300 border border-slate-800">
              State: <span className="capitalize">{avatarState}</span>
            </div>
            <div className="absolute bottom-2 right-2 flex gap-1">
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  lang === "en" ? "bg-cyan-500 text-black" : "text-slate-400 bg-slate-800"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang("bn")}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  lang === "bn" ? "bg-cyan-500 text-black" : "text-slate-400 bg-slate-800"
                }`}
              >
                বাং
              </button>
            </div>
          </div>

          {/* Spoken Text Display Area */}
          <div className="max-h-[90px] min-h-[50px] overflow-y-auto rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 text-xs leading-relaxed text-slate-200">
            {busy ? (
              <span className="text-cyan-400 animate-pulse">Thinking and preparing response...</span>
            ) : (
              lastResponse
            )}
          </div>

          {/* Controls: Microphone + Text Input */}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={toggleMic}
              title={isListening ? "Stop listening" : "Speak naturally in Bangla/English"}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                isListening
                  ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-300"
                  : "border-cyan-500/40 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30"
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>{isListening ? "Listening..." : "Speak"}</span>
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuery(input);
              }}
              className="flex flex-1 gap-1"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={lang === "bn" ? "প্রশ্ন লিখুন বা বলুন..." : "Ask in voice or text..."}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="rounded-xl bg-cyan-500 px-2.5 py-1.5 text-black hover:bg-cyan-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Floating Animated Character Trigger Button */}
      <button
        type="button"
        onClick={handleToggleExpand}
        aria-label="Open Alamin AI Voice Assistant"
        className="group relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-cyan-400 bg-slate-950 shadow-2xl shadow-cyan-500/20 transition-transform hover:scale-110"
      >
        <div className="h-11 w-11 overflow-hidden rounded-full pointer-events-none">
          <AloHuman state={avatarState} />
        </div>
        <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-500 text-[9px] font-bold text-black shadow">
          AI
        </span>
      </button>
    </div>
  );
}
