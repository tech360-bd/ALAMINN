"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/components/admin/lib";
import {
  AlaminFftWaveform,
  HUD_STATE_META,
  HolographicCircuitHud,
  InteractiveHoloGlobe,
  type AlaminHudState,
} from "@/components/admin/alamin-ai-hud-panels";
import {
  buildAutonomousDeliverable,
  buildCircuitSchematic,
  computeGreatCircleRoute,
  type CircuitSchematic,
  type DeliverableFormat,
  type FlightRouteMetrics,
  type GeneratedDeliverable,
  type MicrocontrollerId,
  type PeripheralId,
} from "@/lib/ai/alamin-ai-modules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  Activity,
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe2,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";

type ExecutionStep = {
  id: string;
  name: string;
  status: "COMPLETED" | "FALLBACK" | "INFO";
  latencyMs: number;
  summary: string;
  payload?: unknown;
};

type ChatTurnItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  providerName?: string;
  modelUsed?: string;
  latencyMs?: number;
  executionSteps?: ExecutionStep[];
  circuitSchematic?: CircuitSchematic | null;
  geoRoute?: FlightRouteMetrics | null;
};

type AgentMemory = {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
};

type ProviderOverview = {
  id: string;
  name: string;
  enabled: boolean;
  ready: boolean;
  selectedModel: string;
  freeLimitsSummary: string;
};

const QUICK_COMMANDS = [
  {
    label: "Circuit HUD: DHT11 → ESP32",
    prompt: "Alamin AI, show me how to wire a DHT11 sensor to an ESP32 with safety notes.",
  },
  {
    label: "Circuit HUD: Ultrasonic → Arduino",
    prompt: "How to connect HC-SR04 ultrasonic sensor to Arduino Uno with C++ firmware?",
  },
  {
    label: "3D Flight Radar: Dhaka → London",
    prompt: "Plot the great-circle flight route from Dhaka to London on the 3D globe and list critical POIs.",
  },
  {
    label: "Research Brief (Jara)",
    prompt: "Summarize key executive AI governance practices for higher-education and CRM operations.",
  },
];

export default function AlaminAiWorkstationPage() {
  // Core HUD state & live 9-bar FFT spectrum
  const [hudState, setHudState] = useState<AlaminHudState>("standby");
  const [fftBars, setFftBars] = useState<number[]>([18, 28, 40, 56, 70, 56, 40, 28, 18]);
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<string>("command");

  // Chat & CoT state
  const [capability, setCapability] = useState<"general" | "maya" | "jara">("jara");
  const [preferredProvider, setPreferredProvider] = useState<string>("auto");
  const [commandInput, setCommandInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [inspectedStep, setInspectedStep] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<ChatTurnItem[]>([
    {
      id: "welcome-turn",
      role: "assistant",
      content:
        "Welcome to **Alamin AI** — Autonomous Web Operating Intelligence for your ALAMINN Command Center.\n\nUse voice or text commands to run governed multi-provider reasoning, inspect **Visual Chain-of-Thought** traces, open the **Holographic Circuit Assembler**, track geodesic routes on the **3D HoloGlobe**, or generate **Executive Deliverables**.",
      timestamp: "ONLINE",
      providerName: "ALAMINN Canonical Runtime",
      modelUsed: "alaminn-agent",
      latencyMs: 12,
      executionSteps: [
        {
          id: "boot-1",
          name: "Canonical Identity & RBAC Gate",
          status: "COMPLETED",
          latencyMs: 4,
          summary: "Bound to single canonical identity `alaminn-agent` with session verification",
        },
        {
          id: "boot-2",
          name: "Workstation Modules Initialized",
          status: "COMPLETED",
          latencyMs: 8,
          summary: "Circuit Solver, 3D HoloGlobe, Voice FFT Analyzer, and Document Architect ready",
        },
      ],
    },
  ]);

  // Circuit HUD state
  const [mcuId, setMcuId] = useState<MicrocontrollerId>("esp32-devkit");
  const [peripheralId, setPeripheralId] = useState<PeripheralId>("dht11");
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const activeSchematic = buildCircuitSchematic(mcuId, peripheralId);

  // 3D HoloGlobe state
  const [originCode, setOriginCode] = useState<string>("DAC");
  const [destinationCode, setDestinationCode] = useState<string>("LHR");
  const activeRoute = computeGreatCircleRoute(originCode, destinationCode);

  // Autonomous Document Architect state
  const [docFormat, setDocFormat] = useState<DeliverableFormat>("executive-report");
  const [docTopic, setDocTopic] = useState<string>("Alamin AI Cloud Deployment & Operations Rollout");
  const [docNotes, setDocNotes] = useState<string>("");
  const [generatedDoc, setGeneratedDoc] = useState<GeneratedDeliverable>(() =>
    buildAutonomousDeliverable({
      format: "executive-report",
      topic: "Alamin AI Cloud Deployment & Operations Rollout",
    })
  );
  const [docBusy, setDocBusy] = useState<boolean>(false);

  // Memory & Provider Hub telemetry
  const [memories, setMemories] = useState<AgentMemory[]>([]);
  const [memTitle, setMemTitle] = useState<string>("");
  const [memContent, setMemContent] = useState<string>("");
  const [memBusy, setMemBusy] = useState<boolean>(false);
  const [providers, setProviders] = useState<ProviderOverview[]>([]);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);

  // Audio / WebAudio refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number>(0);

  // Load providers & saved memories
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const hub = await adminFetch<{ providers: ProviderOverview[] }>("/api/v1/admin/ai-agent");
        if (!cancelled) setProviders(hub.data.providers ?? []);
      } catch {
        // Non-fatal if session lacks optional provider overview
      }
      try {
        const mem = await adminFetch<{ memories: AgentMemory[] }>("/api/v1/admin/ai-chat/memories");
        if (!cancelled) setMemories(mem.data.memories ?? []);
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ambient subtle pulse when thinking or executing
  useEffect(() => {
    if (isRecording || (hudState !== "thinking" && hudState !== "executing")) return;
    const timer = window.setInterval(() => {
      setFftBars(
        Array.from({ length: 9 }, (_, i) => {
          const centerBoost = 1 - Math.abs(4 - i) * 0.14;
          return Math.round((35 + Math.random() * 55) * centerBoost);
        })
      );
    }, 110);
    return () => window.clearInterval(timer);
  }, [hudState, isRecording]);

  const displayedFftBars =
    isRecording || hudState === "thinking" || hudState === "executing"
      ? fftBars
      : hudState === "muted"
        ? [12, 12, 12, 12, 12, 12, 12, 12, 12]
        : [18, 28, 42, 58, 74, 58, 42, 28, 18];

  const stopMicrophoneResources = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  useEffect(() => {
    return () => stopMicrophoneResources();
  }, [stopMicrophoneResources]);

  const speakReply = useCallback(
    (markdown: string) => {
      if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      try {
        window.speechSynthesis.cancel();
        const plain = markdown
          .replace(/```[\s\S]*?```/g, "Code block attached in HUD.")
          .replace(/[*#_`>|[\]()]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 550);
        if (!plain) return;
        const utter = new SpeechSynthesisUtterance(plain);
        utter.rate = 1.03;
        window.speechSynthesis.speak(utter);
      } catch {
        // Browser speech synthesis optional
      }
    },
    [ttsEnabled]
  );

  const sendCommand = useCallback(
    async (overridePrompt?: string) => {
      const promptText = (overridePrompt ?? commandInput).trim();
      if (!promptText || sending) return;

      if (!overridePrompt) setCommandInput("");
      setSending(true);
      setHudState("thinking");

      const userTurnId = `u-${Date.now()}`;
      const historySnapshot = messages
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [
        ...prev,
        {
          id: userTurnId,
          role: "user",
          content: promptText,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);

      try {
        const res = await adminFetch<{
          content: string;
          providerName: string;
          modelUsed: string;
          latencyMs: number;
          executionSteps: ExecutionStep[];
          circuitSchematic: CircuitSchematic | null;
          geoRoute: FlightRouteMetrics | null;
        }>("/api/v1/admin/alamin-ai", {
          method: "POST",
          body: JSON.stringify({
            message: promptText,
            capability,
            preferredProvider,
            history: historySnapshot,
          }),
        });

        const payload = res.data;
        setHudState("executing");

        if (payload.circuitSchematic) {
          setMcuId(payload.circuitSchematic.mcu.id);
          setPeripheralId(payload.circuitSchematic.peripheral.id);
        }
        if (payload.geoRoute) {
          setOriginCode(payload.geoRoute.origin.code);
          setDestinationCode(payload.geoRoute.destination.code);
        }

        const assistantId = `a-${Date.now()}`;
        setExpandedTraces((prev) => ({ ...prev, [assistantId]: true }));
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            content: payload.content,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            providerName: payload.providerName,
            modelUsed: payload.modelUsed,
            latencyMs: payload.latencyMs,
            executionSteps: payload.executionSteps,
            circuitSchematic: payload.circuitSchematic,
            geoRoute: payload.geoRoute,
          },
        ]);

        speakReply(payload.content);
        window.setTimeout(() => setHudState("standby"), 650);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Alamin AI command failed");
        setHudState("standby");
      } finally {
        setSending(false);
      }
    },
    [capability, commandInput, messages, preferredProvider, sending, speakReply]
  );

  // Live Microphone Capture + WebAudio 9-bar FFT + STT upload
  const toggleVoiceCapture = async () => {
    if (isRecording) {
      setIsRecording(false);
      mediaRecorderRef.current?.stop();
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Microphone capture requires HTTPS or localhost in a modern browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      analyserRef.current = analyser;

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const updateSpectrum = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(freqData);
        const nextBars: number[] = [];
        for (let b = 0; b < 9; b++) {
          const bin = freqData[b * 2 + 1] ?? 0;
          nextBars.push(Math.max(14, Math.min(100, Math.round((bin / 255) * 100))));
        }
        setFftBars(nextBars);
        rafRef.current = window.requestAnimationFrame(updateSpectrum);
      };

      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopMicrophoneResources();
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (audioBlob.size === 0) {
          setHudState("standby");
          return;
        }
        setHudState("thinking");
        try {
          const fd = new FormData();
          fd.append("file", audioBlob, "alamin-voice.webm");
          const resp = await fetch("/api/v1/admin/ai-agent/tools", {
            method: "POST",
            credentials: "include",
            body: fd,
          });
          const json = await resp.json();
          if (!resp.ok || !json?.data?.text) {
            throw new Error(json?.message || "Configure Groq or Cloudflare Whisper in AI Providers for cloud STT.");
          }
          const transcript = String(json.data.text).trim();
          setCommandInput(transcript);
          toast.success("Voice transcribed — executing command");
          void sendCommand(transcript);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Voice transcription unavailable");
          setHudState("standby");
        }
      };

      recorder.start();
      setIsRecording(true);
      setHudState("listening");
      updateSpectrum();
    } catch {
      toast.error("Microphone permission denied or unavailable.");
      stopMicrophoneResources();
      setHudState("muted");
    }
  };

  const handleDownloadTextFile = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleGenerateDeliverable = async () => {
    if (!docTopic.trim()) {
      toast.error("Enter a deliverable topic first.");
      return;
    }
    setDocBusy(true);
    setHudState("executing");
    try {
      const env = await adminFetch<{ deliverable: GeneratedDeliverable }>(
        "/api/v1/admin/alamin-ai",
        {
          method: "POST",
          body: JSON.stringify({
            action: "deliverable",
            format: docFormat,
            topic: docTopic,
            contextNotes: docNotes,
          }),
        }
      );
      setGeneratedDoc(env.data.deliverable);
      toast.success(`Generated ${env.data.deliverable.filename}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build deliverable");
    } finally {
      setDocBusy(false);
      setHudState("standby");
    }
  };

  const handleSaveMemory = async () => {
    if (!memTitle.trim() || !memContent.trim()) {
      toast.error("Memory title and content are required.");
      return;
    }
    setMemBusy(true);
    try {
      const env = await adminFetch<{ memory: AgentMemory }>("/api/v1/admin/ai-chat/memories", {
        method: "POST",
        body: JSON.stringify({ title: memTitle.trim(), content: memContent.trim() }),
      });
      setMemories((prev) => [env.data.memory, ...prev]);
      setMemTitle("");
      setMemContent("");
      toast.success("Saved to Alamin AI Long-Term Memory.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to save memory");
    } finally {
      setMemBusy(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await adminFetch(`/api/v1/admin/ai-chat/memories/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setMemories((prev) => prev.filter((m) => m.id !== id));
      toast.success("Memory removed.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to delete memory");
    }
  };

  const handleTestProvider = async (providerId: string) => {
    setTestingProvider(providerId);
    try {
      const env = await adminFetch<{ ok: boolean; message: string; latencyMs: number }>(
        "/api/v1/admin/ai-agent/providers",
        {
          method: "POST",
          body: JSON.stringify({ action: "test_provider", providerId }),
        }
      );
      if (env.data.ok) {
        toast.success(`${providerId}: ${env.data.message} (${env.data.latencyMs}ms)`);
      } else {
        toast.error(`${providerId}: ${env.data.message}`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Provider test failed");
    } finally {
      setTestingProvider(null);
    }
  };

  const hudMeta = HUD_STATE_META[hudState];

  return (
    <div className="space-y-5">
      {/* Top JARVIS-Style Command Bar & Live FFT Spectrum Core */}
      <div
        className={`relative overflow-hidden rounded-2xl border bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 p-5 text-slate-100 transition-all duration-300 ${hudMeta.ringClass}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300">
                <Zap className="h-5 w-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                Alamin AI · Autonomous Command Center
              </h1>
              <Badge className={`font-mono text-[11px] border ${hudMeta.badgeClass}`}>
                {hudMeta.label}
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              Web & Cloud VPS Operating Intelligence powered by ALAMINN&apos;s canonical agent runtime,
              multi-provider router, live FFT voice analyzer, circuit solver, and 3D geodesic radar.
            </p>
          </div>

          {/* 9-Bar Live Frequency Visualizer + Audio Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <AlaminFftWaveform bars={displayedFftBars} state={hudState} />

            <Button
              type="button"
              size="sm"
              onClick={() => void toggleVoiceCapture()}
              className={
                isRecording
                  ? "bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
              }
            >
              {isRecording ? (
                <>
                  <MicOff className="h-4 w-4 mr-1.5" />
                  Stop & Transcribe
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 mr-1.5 text-cyan-400" />
                  Voice Command
                </>
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTtsEnabled((v) => !v)}
              className="border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            >
              {ttsEnabled ? (
                <>
                  <Volume2 className="h-4 w-4 mr-1.5 text-emerald-400" />
                  Voice Reply ON
                </>
              ) : (
                <>
                  <VolumeX className="h-4 w-4 mr-1.5 text-slate-400" />
                  Voice Reply OFF
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Multimodal Workstation Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1.5 bg-slate-950/90 p-1.5 rounded-xl border border-slate-800">
          <TabsTrigger value="command" className="gap-1.5 text-xs sm:text-sm">
            <Terminal className="h-4 w-4 text-cyan-400" />
            Command & CoT Stream
          </TabsTrigger>
          <TabsTrigger value="circuit" className="gap-1.5 text-xs sm:text-sm">
            <Cpu className="h-4 w-4 text-purple-400" />
            Circuit Assembler HUD
          </TabsTrigger>
          <TabsTrigger value="globe" className="gap-1.5 text-xs sm:text-sm">
            <Globe2 className="h-4 w-4 text-amber-400" />
            3D HoloGlobe & Radar
          </TabsTrigger>
          <TabsTrigger value="docs" className="gap-1.5 text-xs sm:text-sm">
            <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
            Document Architect
          </TabsTrigger>
          <TabsTrigger value="memory" className="gap-1.5 text-xs sm:text-sm">
            <Brain className="h-4 w-4 text-rose-400" />
            Memory & API Hub
          </TabsTrigger>
        </TabsList>

        {/* 1. COMMAND & VISUAL CHAIN-OF-THOUGHT STREAM */}
        <TabsContent value="command" className="space-y-4">
          {/* Quick Cheat-Sheet Starters */}
          <div className="flex flex-wrap gap-2">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => void sendCommand(q.prompt)}
                disabled={sending}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-slate-950 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-slate-900 hover:border-cyan-400 transition-colors disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                {q.label}
              </button>
            ))}
          </div>

          {/* Conversation + Embedded Agentic Execution Traces */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4 max-h-[600px] overflow-y-auto">
            {messages.map((msg) => {
              const traceOpen = Boolean(expandedTraces[msg.id]);
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-3xl w-full rounded-2xl p-4 border ${
                      msg.role === "user"
                        ? "bg-cyan-950/50 border-cyan-500/40 text-cyan-50"
                        : "bg-slate-900/90 border-slate-800 text-slate-100"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px] text-slate-400 font-mono">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                        {msg.role === "assistant" ? (
                          <>
                            <Bot className="h-3.5 w-3.5 text-cyan-400" />
                            ALAMIN AI
                          </>
                        ) : (
                          "OPERATOR"
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        {msg.providerName && (
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-cyan-300">
                            {msg.providerName} · {msg.modelUsed}
                          </span>
                        )}
                        {typeof msg.latencyMs === "number" && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                            [{msg.latencyMs}ms]
                          </span>
                        )}
                        <span>{msg.timestamp}</span>
                      </div>
                    </div>

                    {/* Visual Chain-of-Thought Execution Tracker */}
                    {msg.executionSteps && msg.executionSteps.length > 0 && (
                      <div className="mb-3 rounded-xl border border-purple-500/30 bg-slate-950/85 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTraces((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          className="w-full flex items-center justify-between px-3 py-2 text-xs font-mono text-purple-200 hover:bg-slate-900/70"
                        >
                          <span className="flex items-center gap-2">
                            {traceOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-purple-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-purple-400" />
                            )}
                            <Activity className="h-3.5 w-3.5 text-purple-400" />
                            Chain-of-Thought Execution Trace ({msg.executionSteps.length} steps)
                          </span>
                          <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
                            COMPLETED
                          </Badge>
                        </button>

                        {traceOpen && (
                          <div className="border-t border-slate-800 divide-y divide-slate-800/70">
                            {msg.executionSteps.map((step) => {
                              const stepKey = `${msg.id}:${step.id}`;
                              const showJson = Boolean(inspectedStep[stepKey]);
                              return (
                                <div key={step.id} className="px-3 py-2 text-xs space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 font-mono font-medium text-slate-200">
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                      <span>{step.name}</span>
                                    </div>
                                    <div className="flex items-center gap-2 font-mono">
                                      <span className="text-cyan-300">[{step.latencyMs}ms]</span>
                                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                        {step.status}
                                      </span>
                                      {step.payload !== undefined && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setInspectedStep((p) => ({
                                              ...p,
                                              [stepKey]: !p[stepKey],
                                            }))
                                          }
                                          className="text-[11px] text-purple-300 hover:underline"
                                        >
                                          {showJson ? "[Hide]" : "[Inspect]"}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="text-slate-400 pl-5">{step.summary}</div>
                                  {showJson && step.payload !== undefined && (
                                    <pre className="ml-5 rounded-lg bg-slate-900 p-2 text-[11px] font-mono text-cyan-200 overflow-x-auto">
                                      {JSON.stringify(step.payload, null, 2)}
                                    </pre>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Message Content */}
                    <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                      {msg.content}
                    </div>

                    {/* Inline Interactive Module Launchers when triggered */}
                    {(msg.circuitSchematic || msg.geoRoute) && (
                      <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap gap-2">
                        {msg.circuitSchematic && (
                          <Button
                            size="sm"
                            onClick={() => setActiveTab("circuit")}
                            className="bg-purple-600 hover:bg-purple-500 text-white text-xs"
                          >
                            <Cpu className="h-3.5 w-3.5 mr-1.5" />
                            Open Interactive Circuit Schematic ({msg.circuitSchematic.title})
                          </Button>
                        )}
                        {msg.geoRoute && (
                          <Button
                            size="sm"
                            onClick={() => setActiveTab("globe")}
                            className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs"
                          >
                            <Globe2 className="h-3.5 w-3.5 mr-1.5" />
                            Open 3D HoloGlobe ({msg.geoRoute.origin.code} → {msg.geoRoute.destination.code})
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Command Bar Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCommand();
            }}
            className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono">CAPABILITY:</span>
                {(["jara", "maya", "general"] as const).map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setCapability(cap)}
                    className={`rounded-lg px-2.5 py-1 font-mono uppercase transition-colors ${
                      capability === cap
                        ? "bg-cyan-500/20 text-cyan-300 border border-cyan-400/50"
                        : "bg-slate-900 text-slate-400 border border-slate-800"
                    }`}
                  >
                    {cap}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono">GATEWAY:</span>
                <select
                  value={preferredProvider}
                  onChange={(e) => setPreferredProvider(e.target.value)}
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs text-slate-200"
                >
                  <option value="auto">Auto Multi-Provider Failover</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.ready ? "✓" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <Input
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Ask Alamin AI anything — e.g., 'Connect DHT11 to ESP32', 'Show flight route Dhaka to London', or research a topic..."
                className="bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500"
                disabled={sending}
              />
              <Button
                type="submit"
                disabled={sending || !commandInput.trim()}
                className="bg-cyan-600 hover:bg-cyan-500 text-white shrink-0"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Send className="h-4 w-4 mr-1.5" />
                    Execute
                  </>
                )}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* 2. HOLOGRAPHIC CIRCUIT ASSEMBLER HUD */}
        <TabsContent value="circuit">
          <HolographicCircuitHud
            schematic={activeSchematic}
            onSelectMcu={setMcuId}
            onSelectPeripheral={setPeripheralId}
            copiedCode={copiedCode}
            onCopyCode={() => {
              void navigator.clipboard?.writeText(activeSchematic.firmwareCode);
              setCopiedCode(true);
              toast.success("Firmware C++ code copied to clipboard.");
              window.setTimeout(() => setCopiedCode(false), 1800);
            }}
            onDownloadIno={() =>
              handleDownloadTextFile(
                `${activeSchematic.id}.ino`,
                activeSchematic.firmwareCode,
                "text/plain;charset=utf-8"
              )
            }
          />
        </TabsContent>

        {/* 3. INTERACTIVE 3D HOLOGLOBE & GEOSPATIAL RADAR */}
        <TabsContent value="globe">
          <InteractiveHoloGlobe
            route={activeRoute}
            onChangeOrigin={setOriginCode}
            onChangeDestination={setDestinationCode}
          />
        </TabsContent>

        {/* 4. AUTONOMOUS DOCUMENT ARCHITECT */}
        <TabsContent value="docs" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <FileText className="h-4 w-4" />
                Autonomous Document Builder
              </div>
              <p className="text-xs text-slate-400">
                Synthesize formula-safe Excel/CSV roadmaps, executive markdown briefs, and slide deck structures ready for download on any device.
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Deliverable Format</label>
                <select
                  value={docFormat}
                  onChange={(e) => setDocFormat(e.target.value as DeliverableFormat)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100"
                >
                  <option value="executive-report">Executive Strategy Brief (.md)</option>
                  <option value="roadmap-csv">Excel / Spreadsheet Roadmap (.csv)</option>
                  <option value="slide-deck">Presentation Slide Deck (.md)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Initiative / Topic</label>
                <Input
                  value={docTopic}
                  onChange={(e) => setDocTopic(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-slate-100"
                  placeholder="Project or report title..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Operator Context Notes (Optional)
                </label>
                <Textarea
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  rows={3}
                  className="bg-slate-900 border-slate-700 text-slate-100"
                  placeholder="Specific KPIs, target dates, or regional focus..."
                />
              </div>

              <Button
                type="button"
                onClick={() => void handleGenerateDeliverable()}
                disabled={docBusy}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                {docBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <Sparkles className="h-4 w-4 mr-1.5" />
                )}
                Synthesize Deliverable
              </Button>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <div className="text-sm font-bold text-white">{generatedDoc.title}</div>
                  <div className="text-xs font-mono text-slate-400">{generatedDoc.filename}</div>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    handleDownloadTextFile(
                      generatedDoc.filename,
                      generatedDoc.content,
                      generatedDoc.mimeType
                    )
                  }
                  className="bg-cyan-600 hover:bg-cyan-500 text-white"
                >
                  <Download className="h-4 w-4 mr-1.5" />
                  Download File
                </Button>
              </div>

              {generatedDoc.previewRows ? (
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 text-cyan-300 font-mono">
                      <tr>
                        {generatedDoc.previewRows[0]?.map((h, idx) => (
                          <th key={idx} className="px-3 py-2 border-b border-slate-800">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-slate-200">
                      {generatedDoc.previewRows.slice(1).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-900/50">
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-3 py-2">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <pre className="rounded-xl bg-slate-900 p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-[380px] overflow-y-auto leading-relaxed">
                  {generatedDoc.content}
                </pre>
              )}
            </div>
          </div>
        </TabsContent>

        {/* 5. LONG-TERM MEMORY & CENTRALIZED API HUB */}
        <TabsContent value="memory" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Persistent Long-Term Memory Vault */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-rose-300">
                  <Brain className="h-4 w-4" />
                  Owner-Scoped Long-Term Memory Vault
                </div>
                <Badge className="bg-slate-800 text-slate-300">{memories.length} Saved</Badge>
              </div>
              <p className="text-xs text-slate-400">
                Explicit memories are stored in your ALAMINN database on your server and automatically ground Alamin AI turns without leaking across accounts.
              </p>

              <div className="space-y-2">
                <Input
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  placeholder="Memory label (e.g., Utho VPS Architecture Preference)"
                  className="bg-slate-900 border-slate-700 text-slate-100"
                />
                <Textarea
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                  rows={2}
                  placeholder="Fact or preference to remember across sessions..."
                  className="bg-slate-900 border-slate-700 text-slate-100"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={memBusy}
                  onClick={() => void handleSaveMemory()}
                  className="bg-rose-600 hover:bg-rose-500 text-white"
                >
                  Save to Memory Vault
                </Button>
              </div>

              <div className="space-y-2 max-h-[240px] overflow-y-auto pt-2">
                {memories.length === 0 ? (
                  <div className="text-xs text-slate-500 italic">
                    No explicit memories saved yet.
                  </div>
                ) : (
                  memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-100">{m.title}</div>
                        <div className="text-slate-400 mt-0.5">{m.content}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory(m.id)}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        aria-label={`Delete memory ${m.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Centralized AI Provider Setup & Live Connection Test */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
                  <KeyRound className="h-4 w-4" />
                  Centralized AI Provider Hub
                </div>
                <Link
                  href="/admin/ai-providers"
                  className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline"
                >
                  Full Key Vault
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
              <p className="text-xs text-slate-400">
                All API keys (Gemini, Groq, OpenRouter, UnoRouter, Ollama, etc.) are AES-256-GCM encrypted at rest on your server. Test live connectivity below:
              </p>

              <div className="space-y-2 max-h-[340px] overflow-y-auto">
                {providers.slice(0, 10).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <span>{p.name}</span>
                        <Badge
                          className={
                            p.ready
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10px]"
                              : "bg-slate-800 text-slate-400 text-[10px]"
                          }
                        >
                          {p.ready ? "READY" : "NEEDS KEY"}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        Model: {p.selectedModel}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={testingProvider === p.id}
                      onClick={() => void handleTestProvider(p.id)}
                      className="h-7 text-xs border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800"
                    >
                      {testingProvider === p.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Test Live"
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
