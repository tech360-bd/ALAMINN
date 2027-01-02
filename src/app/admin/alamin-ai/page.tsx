"use client";

import { RealtimeVoice } from "@/components/admin/realtime-voice";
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
  KnowledgeRagConsolePanel,
  OrchestratorSkillsCodingPanel,
} from "@/components/admin/alamin-ai-os-panels";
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
import type { SafeExecutionStep } from "@/lib/personal-intelligence/safe-timeline";
import type {
  EpistemicKind,
  MemoryAccessScope,
  MemoryRetentionPolicy,
  PersonalMemoryType,
  PersonalMemoryView,
} from "@/lib/personal-intelligence/memory-engine";
import type { MeetingSessionView } from "@/lib/personal-intelligence/meeting-intelligence";
import type { CommitmentView } from "@/lib/personal-intelligence/accountability-engine";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Bot,
  Brain,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  KeyRound,
  Laptop,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";

type ChatTurnItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  providerName?: string;
  modelUsed?: string;
  latencyMs?: number;
  executionTimeline?: SafeExecutionStep[];
  circuitSchematic?: CircuitSchematic | null;
  geoRoute?: FlightRouteMetrics | null;
};

type ProviderOverview = {
  id: string;
  name: string;
  enabled: boolean;
  ready: boolean;
  selectedModel: string;
};

type McpCredentialItem = {
  id: string;
  name: string;
  clientType: string;
  tokenPrefix: string;
  scopes: string[];
  rateLimitPerMin: number;
  status: string;
  lastUsedAt: string | null;
  createdAt: string;
};

type BriefingSummary = {
  horizon: "daily" | "weekly";
  counts: {
    totalOpen: number;
    overdue: number;
    dueInWindow: number;
    awaitingConfirmation: number;
    waitingExternal: number;
    recentlyClosed: number;
  };
};

const QUICK_COMMANDS = [
  {
    label: "Daily Executive Briefing",
    prompt: "Summarize my verified personal priorities and suggest how to triage overdue commitments.",
  },
  {
    label: "Circuit HUD: DHT11 → ESP32",
    prompt: "Show me how to wire a DHT11 sensor to an ESP32 with voltage safety notes.",
  },
  {
    label: "3D Flight Radar: Dhaka → London",
    prompt: "Plot the great-circle flight route from Dhaka to London on the 3D globe.",
  },
];

const SAMPLE_BILINGUAL_TRANSCRIPT = `Speaker 1: আজকের মিটিংয়ে সবাইকে স্বাগতম। আমরা আলআমিন এআই ক্লাউড আর্কিটেকচার নিয়ে সিদ্ধান্ত নিচ্ছি।
Speaker 2: We agreed that all meeting recordings require explicit consent and raw audio will not be retained by default.
Speaker 1: আমি আগামী সপ্তাহে শুক্রবারের মধ্যে সিকিউরিটি চেকলিস্ট প্রস্তুত করব।
Speaker 2: Action item: we will complete the Utho VPS memory audit by 2026-12-20.
Speaker 1: একটি ঝুঁকি আছে — ব্রাউজার ট্যাব বন্ধ হলে রেকর্ডিং থেমে যেতে পারে, তাই মোবাইল কম্প্যানিয়ন অ্যাপ প্রয়োজন।
Speaker 2: Should we enable external Whisper transcription or keep local-only transcript entry first?`;

export default function AlaminAiOperatingSystemPage() {
  // ── Core Status, Emergency Stop & Live Audio Spectrum ──
  const [hudState, setHudState] = useState<AlaminHudState>("standby");
  const [fftBars, setFftBars] = useState<number[]>([18, 28, 42, 58, 72, 58, 42, 28, 18]);
  const [emergencyHalted, setEmergencyHalted] = useState<boolean>(false);
  const [emergencyReason, setEmergencyReason] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(false);
  const [isVoiceCapturing, setIsVoiceCapturing] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<string>("command");

  // ── Command Center & Safe Execution Timeline (No Private CoT) ──
  const [capability, setCapability] = useState<"general" | "maya" | "jara">("jara");
  const [preferredProvider, setPreferredProvider] = useState<string>("auto");
  const [commandInput, setCommandInput] = useState<string>("");
  const [commandConversationId, setCommandConversationId] = useState<string | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [expandedTimelines, setExpandedTimelines] = useState<Record<string, boolean>>({
    "welcome-os": true,
  });
  const [messages, setMessages] = useState<ChatTurnItem[]>([
    {
      id: "welcome-os",
      role: "assistant",
      content:
        "**Alamin AI Personal Intelligence Operating System** is active.\n\nMemory, knowledge, accountability commitments, and inference providers operate as strictly separated layers under the single canonical `alaminn-agent` identity. Private model Chain-of-Thought is never exposed; inspect the **Safe Agent Execution Timeline** above every response for auditable tool inputs, source provenance, and approval gates.",
      timestamp: "READY",
      providerName: "ALAMINN Personal Intelligence Core",
      modelUsed: "alaminn-agent",
      latencyMs: 8,
      executionTimeline: [
        {
          id: "boot-core",
          requestedTask: "Initialize Personal Intelligence OS",
          agentIdentity: "alaminn-agent",
          toolSelected: "personal_intelligence.core_boot",
          toolInputSummary: "Verify RBAC session, emergency stop gate, and encrypted storage",
          sourceReferences: [{ label: "Canonical Agent Runtime", ref: "agent:alaminn-agent" }],
          executionStatus: "succeeded",
          durationMs: 8,
          outputSummary: "All 7 OS subsystems online; external side effects remain approval-gated.",
          errorDetails: null,
          approvalRequired: false,
        },
      ],
    },
  ]);

  // ── Meeting Intelligence (One-Tap Consent-Verified Capture) ──
  const [meetings, setMeetings] = useState<MeetingSessionView[]>([]);
  const [activeMeeting, setActiveMeeting] = useState<MeetingSessionView | null>(null);
  const [meetingTitle, setMeetingTitle] = useState<string>("Executive Strategy & Architecture Sync");
  const [consentChecked, setConsentChecked] = useState<boolean>(false);
  const [consentNote, setConsentNote] = useState<string>(
    "All meeting participants were notified and verbally consented to transcription."
  );
  const [meetingLangHint, setMeetingLangHint] = useState<"bn-en" | "bn" | "en">("bn-en");
  const [meetingScope, setMeetingScope] = useState<"owner_only" | "approved_mcp">("owner_only");
  const [transcriptDraft, setTranscriptDraft] = useState<string>(SAMPLE_BILINGUAL_TRANSCRIPT);
  const [allowExternalStt, setAllowExternalStt] = useState<boolean>(false);
  const [meetingMicRecording, setMeetingMicRecording] = useState<boolean>(false);
  const [meetingBusy, setMeetingBusy] = useState<boolean>(false);

  // ── Structured Personal Memory Engine ──
  const [personalMemories, setPersonalMemories] = useState<PersonalMemoryView[]>([]);
  const [memType, setMemType] = useState<PersonalMemoryType>("personal_preference");
  const [memEpistemic, setMemEpistemic] = useState<EpistemicKind>("fact");
  const [memScope, setMemScope] = useState<MemoryAccessScope>("owner_only");
  const [memRetention, setMemRetention] = useState<MemoryRetentionPolicy>("indefinite");
  const [memTitle, setMemTitle] = useState<string>("");
  const [memContent, setMemContent] = useState<string>("");
  const [memBusy, setMemBusy] = useState<boolean>(false);

  // ── Closed-Loop Accountability Engine ──
  const [commitments, setCommitments] = useState<CommitmentView[]>([]);
  const [briefing, setBriefing] = useState<BriefingSummary | null>(null);
  const [briefingHorizon, setBriefingHorizon] = useState<"daily" | "weekly">("daily");
  const [newTaskTitle, setNewTaskTitle] = useState<string>("");
  const [newTaskDue, setNewTaskDue] = useState<string>("");
  const [newTaskPriority, setNewTaskPriority] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [evidenceDrafts, setEvidenceDrafts] = useState<Record<string, string>>({});
  const [commitmentBusy, setCommitmentBusy] = useState<boolean>(false);

  // ── Remote MCP Server & Multi-Device Credentials ──
  const [mcpCredentials, setMcpCredentials] = useState<McpCredentialItem[]>([]);
  const [availableMcpScopes, setAvailableMcpScopes] = useState<string[]>([]);
  const [mcpName, setMcpName] = useState<string>("Owner Laptop Companion");
  const [mcpClientType, setMcpClientType] = useState<"laptop" | "mobile" | "coding_agent" | "web_connector">("laptop");
  const [selectedMcpScopes, setSelectedMcpScopes] = useState<string[]>([
    "knowledge:read",
    "memory:read",
    "commitments:read",
  ]);
  const [newlyIssuedToken, setNewlyIssuedToken] = useState<string | null>(null);
  const [mcpBusy, setMcpBusy] = useState<boolean>(false);

  // ── Hardware / Globe / Deliverable Workstation Modules ──
  const [mcuId, setMcuId] = useState<MicrocontrollerId>("esp32-devkit");
  const [peripheralId, setPeripheralId] = useState<PeripheralId>("dht11");
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [originCode, setOriginCode] = useState<string>("DAC");
  const [destinationCode, setDestinationCode] = useState<string>("LHR");
  const [docFormat, setDocFormat] = useState<DeliverableFormat>("executive-report");
  const [docTopic, setDocTopic] = useState<string>("Alamin AI Personal Intelligence Rollout");
  const [generatedDoc, setGeneratedDoc] = useState<GeneratedDeliverable>(() =>
    buildAutonomousDeliverable({
      format: "executive-report",
      topic: "Alamin AI Personal Intelligence Rollout",
    })
  );

  // ── Privacy Export / Purge & Provider Hub ──
  const [providers, setProviders] = useState<ProviderOverview[]>([]);
  const [purgePhrase, setPurgePhrase] = useState<string>("");
  const [privacyBusy, setPrivacyBusy] = useState<boolean>(false);

  // ── WebAudio Refs ──
  const micStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);

  const stopAudioCapture = useCallback(() => {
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
  }, []);

  useEffect(() => () => stopAudioCapture(), [stopAudioCapture]);

  const reloadAll = useCallback(async (horizon: "daily" | "weekly" = "daily") => {
    try {
      const [coreRes, memRes, meetRes, commRes, mcpRes, hubRes] = await Promise.allSettled([
        adminFetch<{ emergencyStop: { halted: boolean; reason: string | null } }>("/api/v1/admin/alamin-ai"),
        adminFetch<{ memories: PersonalMemoryView[] }>("/api/v1/admin/alamin-ai/memory"),
        adminFetch<{ meetings: MeetingSessionView[] }>("/api/v1/admin/alamin-ai/meetings"),
        adminFetch<{ commitments: CommitmentView[]; briefing: BriefingSummary }>(
          `/api/v1/admin/alamin-ai/commitments?briefing=${horizon}`
        ),
        adminFetch<{ credentials: McpCredentialItem[]; availableScopes: string[] }>(
          "/api/v1/admin/alamin-ai/mcp-clients"
        ),
        adminFetch<{ providers: ProviderOverview[] }>("/api/v1/admin/ai-agent"),
      ]);

      if (coreRes.status === "fulfilled") {
        setEmergencyHalted(coreRes.value.data.emergencyStop.halted);
        setEmergencyReason(coreRes.value.data.emergencyStop.reason);
      }
      if (memRes.status === "fulfilled") {
        setPersonalMemories(memRes.value.data.memories ?? []);
      }
      if (meetRes.status === "fulfilled") {
        const list = meetRes.value.data.meetings ?? [];
        setMeetings(list);
        setActiveMeeting((prev) => (prev ? list.find((m) => m.id === prev.id) ?? list[0] ?? null : list[0] ?? null));
      }
      if (commRes.status === "fulfilled") {
        setCommitments(commRes.value.data.commitments ?? []);
        setBriefing(commRes.value.data.briefing ?? null);
      }
      if (mcpRes.status === "fulfilled") {
        setMcpCredentials(mcpRes.value.data.credentials ?? []);
        setAvailableMcpScopes(mcpRes.value.data.availableScopes ?? []);
      }
      if (hubRes.status === "fulfilled") {
        setProviders(hubRes.value.data.providers ?? []);
      }
    } catch {
      // Handled per-settled promise
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) await reloadAll(briefingHorizon);
    })();
    return () => {
      cancelled = true;
    };
  }, [briefingHorizon, reloadAll]);

  useEffect(() => {
    if (isVoiceCapturing || meetingMicRecording) return;
    if (hudState !== "thinking" && hudState !== "executing") return;
    const timer = window.setInterval(() => {
      setFftBars(
        Array.from({ length: 9 }, (_, i) => {
          const boost = 1 - Math.abs(4 - i) * 0.14;
          return Math.round((34 + Math.random() * 54) * boost);
        })
      );
    }, 120);
    return () => window.clearInterval(timer);
  }, [hudState, isVoiceCapturing, meetingMicRecording]);

  const displayedFftBars =
    isVoiceCapturing || meetingMicRecording || hudState === "thinking" || hudState === "executing"
      ? fftBars
      : emergencyHalted || hudState === "muted"
        ? [12, 12, 12, 12, 12, 12, 12, 12, 12]
        : [18, 28, 42, 58, 72, 58, 42, 28, 18];

  // ── Emergency Execution Stop Toggle ──
  const toggleEmergencyStop = async () => {
    const nextHalted = !emergencyHalted;
    try {
      const res = await adminFetch<{ emergencyStop: { halted: boolean; reason: string | null } }>(
        "/api/v1/admin/alamin-ai",
        {
          method: "POST",
          body: JSON.stringify({
            action: "emergency_stop",
            halted: nextHalted,
            reason: nextHalted ? "Manual operator kill-switch activated in Command Center" : undefined,
          }),
        }
      );
      setEmergencyHalted(res.data.emergencyStop.halted);
      setEmergencyReason(res.data.emergencyStop.reason);
      setHudState(res.data.emergencyStop.halted ? "muted" : "standby");
      toast[nextHalted ? "warning" : "success"](
        nextHalted
          ? "Emergency Execution Stop ENGAGED — autonomous turns & MCP writes halted."
          : "Emergency Execution Stop cleared."
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to toggle Emergency Stop");
    }
  };

  // ── Safe Agent Command Execution ──
  const sendCommand = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? commandInput).trim();
      if (!text || sending) return;
      if (!overridePrompt) setCommandInput("");
      setSending(true);
      setHudState("thinking");

      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: "user",
          content: text,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);

      try {
        const res = await adminFetch<{
          content: string;
          providerName: string;
          modelUsed: string;
          latencyMs: number;
          executionTimeline: SafeExecutionStep[];
          conversationId: string;
          executionId: string;
          circuitSchematic: CircuitSchematic | null;
          geoRoute: FlightRouteMetrics | null;
        }>("/api/v1/admin/alamin-ai", {
          method: "POST",
          body: JSON.stringify({
            message: text,
            capability,
            preferredProvider,
            ...(commandConversationId ? { conversationId: commandConversationId } : {}),
            idempotencyKey: typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `command-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          }),
        });

        const d = res.data;
        if (d.conversationId) setCommandConversationId(d.conversationId);
        setHudState("executing");
        if (d.circuitSchematic) {
          setMcuId(d.circuitSchematic.mcu.id);
          setPeripheralId(d.circuitSchematic.peripheral.id);
        }
        if (d.geoRoute) {
          setOriginCode(d.geoRoute.origin.code);
          setDestinationCode(d.geoRoute.destination.code);
        }

        const turnId = `a-${Date.now()}`;
        setExpandedTimelines((prev) => ({ ...prev, [turnId]: true }));
        setMessages((prev) => [
          ...prev,
          {
            id: turnId,
            role: "assistant",
            content: d.content,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            providerName: d.providerName,
            modelUsed: d.modelUsed,
            latencyMs: d.latencyMs,
            executionTimeline: d.executionTimeline,
            circuitSchematic: d.circuitSchematic,
            geoRoute: d.geoRoute,
          },
        ]);

        if (ttsEnabled && typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(
            d.content.replace(/[*#_`>|[\]()]/g, " ").slice(0, 480)
          );
          window.speechSynthesis.speak(utter);
        }
        window.setTimeout(() => setHudState("standby"), 500);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Command failed");
        setHudState(emergencyHalted ? "muted" : "standby");
      } finally {
        setSending(false);
      }
    },
    [capability, commandConversationId, commandInput, emergencyHalted, preferredProvider, sending, ttsEnabled]
  );

  // ── Quick Voice Note Capture in Command Bar ──
  const toggleVoiceNote = async () => {
    if (isVoiceCapturing) {
      setIsVoiceCapturing(false);
      mediaRecorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error("Microphone capture requires HTTPS or localhost.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const freq = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(freq);
        setFftBars(
          Array.from({ length: 9 }, (_, b) =>
            Math.max(14, Math.min(100, Math.round(((freq[b * 2 + 1] ?? 0) / 255) * 100)))
          )
        );
        rafRef.current = window.requestAnimationFrame(tick);
      };

      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stopAudioCapture();
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (blob.size === 0) return setHudState("standby");
        setHudState("thinking");
        try {
          const fd = new FormData();
          fd.append("file", blob, "voice-command.webm");
          const resp = await fetch("/api/v1/admin/ai-agent/tools", {
            method: "POST",
            credentials: "include",
            body: fd,
          });
          const json = await resp.json();
          if (!resp.ok || !json?.data?.text) {
            throw new Error(json?.message || "Configure Whisper STT key in AI Providers.");
          }
          void sendCommand(String(json.data.text));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Voice transcription failed");
          setHudState("standby");
        }
      };
      recorder.start();
      setIsVoiceCapturing(true);
      setHudState("listening");
      tick();
    } catch {
      toast.error("Microphone permission denied.");
      stopAudioCapture();
    }
  };

  // ── Meeting Intelligence Handlers ──
  const handleStartMeeting = async () => {
    if (!consentChecked) {
      toast.error("Recording consent must be verified before capture starts.");
      return;
    }
    setMeetingBusy(true);
    try {
      const env = await adminFetch<{ meeting: MeetingSessionView }>(
        "/api/v1/admin/alamin-ai/meetings",
        {
          method: "POST",
          body: JSON.stringify({
            action: "start",
            title: meetingTitle,
            consentVerified: consentChecked,
            consentNote,
            captureSource: "web_browser",
            languageHint: meetingLangHint,
            accessScope: meetingScope,
          }),
        }
      );
      setMeetings((prev) => [env.data.meeting, ...prev]);
      setActiveMeeting(env.data.meeting);
      toast.success("Meeting capture started — recording indicator active.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to start meeting");
    } finally {
      setMeetingBusy(false);
    }
  };

  const handleStopMeeting = async (meetingId: string) => {
    setMeetingBusy(true);
    if (meetingMicRecording) {
      setMeetingMicRecording(false);
      mediaRecorderRef.current?.stop();
    }
    try {
      const env = await adminFetch<{ meeting: MeetingSessionView }>(
        "/api/v1/admin/alamin-ai/meetings",
        {
          method: "POST",
          body: JSON.stringify({ action: "stop", meetingId }),
        }
      );
      setActiveMeeting(env.data.meeting);
      setMeetings((prev) => prev.map((m) => (m.id === meetingId ? env.data.meeting : m)));
      toast.success("Meeting capture stopped.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to stop meeting");
    } finally {
      setMeetingBusy(false);
    }
  };

  const handleAnalyzeTranscript = async (meetingId: string) => {
    if (!transcriptDraft.trim()) {
      toast.error("Provide Bangla/English transcript text or upload audio.");
      return;
    }
    setMeetingBusy(true);
    try {
      const env = await adminFetch<{
        meeting: MeetingSessionView;
        createdCommitmentIds: string[];
      }>("/api/v1/admin/alamin-ai/meetings", {
        method: "POST",
        body: JSON.stringify({
          action: "analyze",
          meetingId,
          transcriptText: transcriptDraft,
        }),
      });
      setActiveMeeting(env.data.meeting);
      await reloadAll(briefingHorizon);
      toast.success(
        `Meeting analyzed: extracted ${env.data.createdCommitmentIds.length} commitment(s) with transcript provenance.`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Transcript analysis failed");
    } finally {
      setMeetingBusy(false);
    }
  };

  const handleRecordLiveMeetingAudio = async (meetingId: string) => {
    if (meetingMicRecording) {
      setMeetingMicRecording(false);
      mediaRecorderRef.current?.stop();
      return;
    }
    if (!allowExternalStt) {
      toast.error("Enable external STT provider sharing below before uploading raw audio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stopAudioCapture();
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (blob.size === 0) return;
        setMeetingBusy(true);
        try {
          const fd = new FormData();
          fd.append("meetingId", meetingId);
          fd.append("allowExternalStt", "true");
          fd.append("file", blob, "meeting-audio.webm");
          const resp = await fetch("/api/v1/admin/alamin-ai/meetings", {
            method: "POST",
            credentials: "include",
            body: fd,
          });
          const json = await resp.json();
          if (!resp.ok) throw new Error(json?.message || "Audio STT failed");
          setActiveMeeting(json.data.meeting);
          await reloadAll(briefingHorizon);
          toast.success("Audio transcribed & analyzed (raw audio discarded).");
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Meeting audio transcription failed");
        } finally {
          setMeetingBusy(false);
        }
      };
      recorder.start();
      setMeetingMicRecording(true);
      setHudState("listening");
    } catch {
      toast.error("Unable to access microphone.");
    }
  };

  const handleDeleteMeeting = async (meetingId: string) => {
    try {
      await adminFetch(`/api/v1/admin/alamin-ai/meetings?id=${encodeURIComponent(meetingId)}`, {
        method: "DELETE",
      });
      await reloadAll(briefingHorizon);
      toast.success("Meeting deleted and transcript scrubbed.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to delete meeting");
    }
  };

  // ── Personal Memory Handlers ──
  const handleCreateMemory = async () => {
    if (!memTitle.trim() || !memContent.trim()) {
      toast.error("Title and content are required.");
      return;
    }
    setMemBusy(true);
    try {
      await adminFetch("/api/v1/admin/alamin-ai/memory", {
        method: "POST",
        body: JSON.stringify({
          memoryType: memType,
          epistemicKind: memEpistemic,
          title: memTitle,
          content: memContent,
          accessScope: memScope,
          retentionPolicy: memRetention,
          explicitHumanVerification: memEpistemic === "fact" || memEpistemic === "user_instruction",
        }),
      });
      setMemTitle("");
      setMemContent("");
      await reloadAll(briefingHorizon);
      toast.success("Saved encrypted Personal Memory item.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to save memory");
    } finally {
      setMemBusy(false);
    }
  };

  const handleVerifyMemory = async (memoryId: string) => {
    try {
      await adminFetch("/api/v1/admin/alamin-ai/memory", {
        method: "PATCH",
        body: JSON.stringify({
          memoryId,
          epistemicKind: "fact",
          confirmAsVerified: true,
          correctionNote: "Owner explicitly verified item in Personal Memory Engine",
        }),
      });
      await reloadAll(briefingHorizon);
      toast.success("Memory verified and promoted to confirmed fact.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Verification failed");
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    try {
      await adminFetch(`/api/v1/admin/alamin-ai/memory?id=${encodeURIComponent(memoryId)}`, {
        method: "DELETE",
      });
      await reloadAll(briefingHorizon);
      toast.success("Memory item scrubbed.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Deletion failed");
    }
  };

  // ── Accountability Engine Handlers ──
  const handleCreateCommitment = async () => {
    if (!newTaskTitle.trim()) {
      toast.error("Commitment title is required.");
      return;
    }
    setCommitmentBusy(true);
    try {
      await adminFetch("/api/v1/admin/alamin-ai/commitments", {
        method: "POST",
        body: JSON.stringify({
          title: newTaskTitle,
          priority: newTaskPriority,
          dueAt: newTaskDue ? new Date(newTaskDue).toISOString() : null,
          syncCrmTask: true,
        }),
      });
      setNewTaskTitle("");
      setNewTaskDue("");
      await reloadAll(briefingHorizon);
      toast.success("Commitment created and linked to ALAMINN CRM Tasks.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create commitment");
    } finally {
      setCommitmentBusy(false);
    }
  };

  const handleCommitmentAction = async (
    commitmentId: string,
    action: "confirm" | "snooze" | "delegate" | "cancel" | "complete"
  ) => {
    const evidence = evidenceDrafts[commitmentId]?.trim();
    if (action === "complete" && (!evidence || evidence.length < 4)) {
      toast.error("Enter completion evidence (>= 4 chars) before marking a commitment closed.");
      return;
    }
    try {
      await adminFetch("/api/v1/admin/alamin-ai/commitments", {
        method: "PATCH",
        body: JSON.stringify({
          commitmentId,
          action,
          ...(action === "complete" ? { completionEvidence: evidence } : {}),
          ...(action === "delegate" ? { waitingOnLabel: evidence || "External partner" } : {}),
        }),
      });
      await reloadAll(briefingHorizon);
      toast.success(`Commitment updated: ${action}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action rejected");
    }
  };

  // ── Remote MCP Client Credential Handlers ──
  const handleIssueMcp = async () => {
    if (!mcpName.trim() || selectedMcpScopes.length === 0) {
      toast.error("Provide client name and at least one permission scope.");
      return;
    }
    setMcpBusy(true);
    try {
      const env = await adminFetch<{ rawToken: string }>("/api/v1/admin/alamin-ai/mcp-clients", {
        method: "POST",
        body: JSON.stringify({
          name: mcpName,
          clientType: mcpClientType,
          scopes: selectedMcpScopes,
          rateLimitPerMin: 60,
        }),
      });
      setNewlyIssuedToken(env.data.rawToken);
      await reloadAll(briefingHorizon);
      toast.success("Scoped MCP credential issued.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unable to issue MCP credential");
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRevokeMcp = async (id: string) => {
    try {
      await adminFetch(`/api/v1/admin/alamin-ai/mcp-clients?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await reloadAll(briefingHorizon);
      toast.success("MCP credential revoked immediately.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Revocation failed");
    }
  };

  // ── Privacy Export & Deletion ──
  const handleExportBundle = async () => {
    setPrivacyBusy(true);
    try {
      const env = await adminFetch<{ bundle: unknown }>("/api/v1/admin/alamin-ai/privacy");
      const json = JSON.stringify(env.data.bundle, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `alamin-ai-personal-intelligence-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Personal Intelligence archive exported.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handlePurgePersonalData = async () => {
    setPrivacyBusy(true);
    try {
      await adminFetch("/api/v1/admin/alamin-ai/privacy", {
        method: "POST",
        body: JSON.stringify({ confirmPhrase: purgePhrase }),
      });
      setPurgePhrase("");
      await reloadAll(briefingHorizon);
      toast.success("Personal Intelligence records purged and MCP tokens revoked.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Purge rejected");
    } finally {
      setPrivacyBusy(false);
    }
  };

  const downloadText = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeSchematic = buildCircuitSchematic(mcuId, peripheralId);
  const activeRoute = computeGreatCircleRoute(originCode, destinationCode);
  const hudMeta = HUD_STATE_META[emergencyHalted ? "muted" : hudState];

  return (
    <div className="space-y-5">
      <RealtimeVoice />
      {/* Top Personal Intelligence OS Command Header + Emergency Stop */}
      <div
        className={`rounded-2xl border bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 p-5 text-slate-100 transition-all ${hudMeta.ringClass}`}
      >
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300">
                <Zap className="h-5 w-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                Alamin AI · Personal Intelligence & Life OS
              </h1>
              <Badge className={`font-mono text-[11px] border ${hudMeta.badgeClass}`}>
                {emergencyHalted ? "EMERGENCY STOP ACTIVE" : hudMeta.label}
              </Badge>
              <Badge className="bg-purple-500/20 text-purple-200 border border-purple-400/40 font-mono text-[11px]">
                TRUST BOUNDARY: OWNER PRIVATE
              </Badge>
              {activeMeeting?.status === "recording" && (
                <Badge className="bg-rose-600 text-white animate-pulse font-mono text-[11px]">
                  ● REC CONSENT VERIFIED
                </Badge>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-400 max-w-3xl">
              Single canonical <code className="text-cyan-300">alaminn-agent</code> core · Encrypted
              Personal Memory · Consent-verified Bangla/English Meeting Intelligence · Closed-loop
              Accountability · Scoped Remote MCP Server.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <AlaminFftWaveform
              bars={displayedFftBars}
              state={emergencyHalted ? "muted" : hudState}
            />

            <Button
              type="button"
              size="sm"
              disabled={emergencyHalted}
              onClick={() => void toggleVoiceNote()}
              className={
                isVoiceCapturing
                  ? "bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
              }
            >
              {isVoiceCapturing ? (
                <>
                  <MicOff className="h-4 w-4 mr-1.5" />
                  Stop Voice
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 mr-1.5 text-cyan-400" />
                  Voice Note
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
                <Volume2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => void toggleEmergencyStop()}
              className={
                emergencyHalted
                  ? "bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  : "bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              }
            >
              <AlertOctagon className="h-4 w-4 mr-1.5" />
              {emergencyHalted ? "Resume Execution" : "Emergency Stop"}
            </Button>
          </div>
        </div>

        {emergencyHalted && (
          <div className="mt-3 rounded-xl border border-rose-500/50 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
            <span>
              <strong>Execution Halted:</strong> {emergencyReason || "Operator emergency stop active"}.
              Memory inspection and data export remain accessible.
            </span>
          </div>
        )}
      </div>

      {/* Seven Integrated Life OS Subsystems */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1.5 bg-slate-950/90 p-1.5 rounded-xl border border-slate-800">
          <TabsTrigger value="command" className="gap-1.5 text-xs">
            <Terminal className="h-3.5 w-3.5 text-cyan-400" />
            Command & Safe Timeline
          </TabsTrigger>
          <TabsTrigger value="meetings" className="gap-1.5 text-xs">
            <Radio className="h-3.5 w-3.5 text-rose-400" />
            Meeting Intelligence (BN/EN)
          </TabsTrigger>
          <TabsTrigger value="accountability" className="gap-1.5 text-xs">
            <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
            Accountability ({briefing?.counts.totalOpen ?? 0})
          </TabsTrigger>
          <TabsTrigger value="memory" className="gap-1.5 text-xs">
            <Brain className="h-3.5 w-3.5 text-purple-400" />
            Personal Memory ({personalMemories.length})
          </TabsTrigger>
          <TabsTrigger value="knowledge_rag" className="gap-1.5 text-xs">
            <FileText className="h-3.5 w-3.5 text-sky-400" />
            Knowledge &amp; RAG
          </TabsTrigger>
          <TabsTrigger value="orchestrator" className="gap-1.5 text-xs">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            Agents, Skills &amp; Coding
          </TabsTrigger>
          <TabsTrigger value="mcp" className="gap-1.5 text-xs">
            <Laptop className="h-3.5 w-3.5 text-emerald-400" />
            MCP & Multi-Device ({mcpCredentials.filter((c) => c.status === "active").length})
          </TabsTrigger>
          <TabsTrigger value="workstation" className="gap-1.5 text-xs">
            <Cpu className="h-3.5 w-3.5 text-blue-400" />
            Circuit, Globe & Docs
          </TabsTrigger>
          <TabsTrigger value="privacy" className="gap-1.5 text-xs">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-400" />
            Privacy, Audit & Providers
          </TabsTrigger>
        </TabsList>

        {/* ── TAB 1: COMMAND & SAFE AGENT EXECUTION TIMELINE ── */}
        <TabsContent value="command" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q.label}
                type="button"
                disabled={sending || emergencyHalted}
                onClick={() => void sendCommand(q.prompt)}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-slate-950 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-slate-900 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                {q.label}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4 max-h-[560px] overflow-y-auto">
            {messages.map((msg) => {
              const timelineOpen = Boolean(expandedTimelines[msg.id]);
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
                            ALAMIN AI (`alaminn-agent`)
                          </>
                        ) : (
                          "OWNER / OPERATOR"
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
                            {msg.latencyMs}ms
                          </span>
                        )}
                        <span>{msg.timestamp}</span>
                      </div>
                    </div>

                    {/* SAFE AGENT EXECUTION TIMELINE (Zero private CoT exposure) */}
                    {msg.executionTimeline && msg.executionTimeline.length > 0 && (
                      <div className="mb-3 rounded-xl border border-cyan-500/30 bg-slate-950/90 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTimelines((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                          }
                          className="w-full flex items-center justify-between px-3 py-2 text-xs font-mono text-cyan-200 hover:bg-slate-900/70"
                        >
                          <span className="flex items-center gap-2">
                            {timelineOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-cyan-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-cyan-400" />
                            )}
                            <Activity className="h-3.5 w-3.5 text-cyan-400" />
                            Safe Agent Execution Timeline ({msg.executionTimeline.length} audited steps)
                          </span>
                          <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
                            NO HIDDEN COT
                          </Badge>
                        </button>

                        {timelineOpen && (
                          <div className="border-t border-slate-800 divide-y divide-slate-800/70">
                            {msg.executionTimeline.map((step) => (
                              <div key={step.id} className="px-3 py-2.5 text-xs space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                                  <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                    {step.toolSelected}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-slate-400">agent={step.agentIdentity}</span>
                                    <span className="text-cyan-300">{step.durationMs}ms</span>
                                    <Badge className="bg-slate-800 text-emerald-300 text-[10px]">
                                      {step.executionStatus}
                                    </Badge>
                                    {step.approvalRequired && (
                                      <Badge className="bg-amber-500/20 text-amber-300 text-[10px]">
                                        APPROVAL REQUIRED
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                                <div className="text-slate-400 pl-5">
                                  <strong className="text-slate-300">Input:</strong> {step.toolInputSummary}
                                </div>
                                <div className="text-slate-300 pl-5">
                                  <strong>Output:</strong> {step.outputSummary}
                                </div>
                                {step.sourceReferences.length > 0 && (
                                  <div className="pl-5 flex flex-wrap gap-1.5 pt-0.5">
                                    {step.sourceReferences.map((s, idx) => (
                                      <span
                                        key={idx}
                                        className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-cyan-300"
                                      >
                                        ref: {s.label} ({s.ref})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</div>

                    {(msg.circuitSchematic || msg.geoRoute) && (
                      <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap gap-2">
                        {msg.circuitSchematic && (
                          <Button
                            size="sm"
                            onClick={() => setActiveTab("workstation")}
                            className="bg-purple-600 hover:bg-purple-500 text-white text-xs"
                          >
                            <Cpu className="h-3.5 w-3.5 mr-1.5" />
                            View Circuit Schematic
                          </Button>
                        )}
                        {msg.geoRoute && (
                          <Button
                            size="sm"
                            onClick={() => setActiveTab("workstation")}
                            className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs"
                          >
                            <Globe2 className="h-3.5 w-3.5 mr-1.5" />
                            View 3D Geodesic Radar
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCommand();
            }}
            className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-mono">CAPABILITY:</span>
                {(["jara", "maya", "general"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCapability(c)}
                    className={`rounded-lg px-2.5 py-1 font-mono uppercase ${
                      capability === c
                        ? "bg-cyan-500/20 text-cyan-300 border border-cyan-400/50"
                        : "bg-slate-900 text-slate-400 border border-slate-800"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-mono">PROVIDER:</span>
                <select
                  value={preferredProvider}
                  onChange={(e) => setPreferredProvider(e.target.value)}
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs text-slate-200"
                >
                  <option value="auto">Auto Gateway (Memory Survives Provider Switch)</option>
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
                disabled={sending || emergencyHalted}
                placeholder="Issue an instruction to Alamin AI..."
                className="bg-slate-900 border-slate-700 text-slate-100"
              />
              <Button
                type="submit"
                disabled={sending || emergencyHalted || !commandInput.trim()}
                className="bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* ── TAB 2: ONE-TAP CONSENT-VERIFIED MEETING INTELLIGENCE ── */}
        <TabsContent value="meetings" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Capture & Consent Gate */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center gap-2 text-sm font-bold text-rose-300">
                <Radio className="h-4 w-4" />
                One-Tap Meeting Capture (Consent Mandatory)
              </div>
              <p className="text-xs text-slate-400">
                Supports Bangla (`বাংলা`) & English speaker-labeled transcripts. Raw audio is discarded after transcription. Note: Web browsers stop recording if suspended—pair a Mobile Companion via MCP for background capture.
              </p>

              <Input
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="Meeting title..."
                className="bg-slate-900 border-slate-700 text-slate-100"
              />

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Language</label>
                  <select
                    value={meetingLangHint}
                    onChange={(e) => setMeetingLangHint(e.target.value as "bn-en" | "bn" | "en")}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="bn-en">Bangla + English</option>
                    <option value="bn">Bangla (বাংলা)</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">MCP Access</label>
                  <select
                    value={meetingScope}
                    onChange={(e) => setMeetingScope(e.target.value as "owner_only" | "approved_mcp")}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="owner_only">Owner Only</option>
                    <option value="approved_mcp">Approved MCP</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-950/20 p-2.5 text-xs text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm all participants have been notified and explicitly consented to meeting recording/transcription (no secret recording).
                </span>
              </label>

              <Input
                value={consentNote}
                onChange={(e) => setConsentNote(e.target.value)}
                placeholder="Consent verification note..."
                className="bg-slate-900 border-slate-700 text-xs text-slate-200"
              />

              <div className="flex gap-2">
                <Button
                  type="button"
                  disabled={meetingBusy || !consentChecked}
                  onClick={() => void handleStartMeeting()}
                  className="flex-1 bg-rose-600 hover:bg-rose-500 text-white"
                >
                  <Radio className="h-4 w-4 mr-1.5" />
                  Start Capture
                </Button>
                {activeMeeting && activeMeeting.status === "recording" && (
                  <Button
                    type="button"
                    onClick={() => void handleStopMeeting(activeMeeting.id)}
                    className="bg-slate-200 hover:bg-white text-slate-950 font-bold"
                  >
                    <Square className="h-4 w-4 mr-1" />
                    Stop
                  </Button>
                )}
              </div>

              {/* Meeting History List */}
              <div className="pt-2 border-t border-slate-800 space-y-1.5 max-h-[220px] overflow-y-auto">
                <div className="text-[11px] font-mono uppercase text-slate-400">
                  Meeting Archive ({meetings.length})
                </div>
                {meetings.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => setActiveMeeting(m)}
                    className={`cursor-pointer rounded-xl border px-3 py-2 text-xs flex items-center justify-between ${
                      activeMeeting?.id === m.id
                        ? "border-cyan-400 bg-slate-900"
                        : "border-slate-800 bg-slate-900/40 hover:bg-slate-900"
                    }`}
                  >
                    <div className="truncate">
                      <div className="font-semibold text-slate-100 truncate">{m.title}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {m.status} · {m.languageHint}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        void handleDeleteMeeting(m.id);
                      }}
                      className="text-slate-500 hover:text-rose-400 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Active Meeting Workspace, Bilingual Transcript & Extracted Provenance */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4 text-slate-100">
              {!activeMeeting ? (
                <div className="text-sm text-slate-400 py-12 text-center">
                  Verify participant consent and click <strong>Start Capture</strong> to begin a Meeting Intelligence session.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-white">{activeMeeting.title}</h3>
                      <div className="text-xs font-mono text-slate-400">
                        Status: <span className="text-cyan-300">{activeMeeting.status}</span> · Consent:{" "}
                        {activeMeeting.consentNote} · Audio Retained: {String(activeMeeting.audioRetained)}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRecordLiveMeetingAudio(activeMeeting.id)}
                        className="border-slate-700 bg-slate-900 text-xs text-slate-200"
                      >
                        <Mic className="h-3.5 w-3.5 mr-1 text-rose-400" />
                        {meetingMicRecording ? "Stop & Transcribe Audio" : "Record Mic Audio"}
                      </Button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-400">
                    <input
                      type="checkbox"
                      checked={allowExternalStt}
                      onChange={(e) => setAllowExternalStt(e.target.checked)}
                    />
                    Authorize sending audio to configured external Whisper STT provider (logged in providerSharingLog)
                  </label>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-300">
                      Bangla / English Speaker Transcript Input (Speaker labels never invent real names)
                    </label>
                    <Textarea
                      value={transcriptDraft}
                      onChange={(e) => setTranscriptDraft(e.target.value)}
                      rows={5}
                      className="bg-slate-900 border-slate-700 font-mono text-xs text-slate-100"
                    />
                    <Button
                      size="sm"
                      disabled={meetingBusy}
                      onClick={() => void handleAnalyzeTranscript(activeMeeting.id)}
                      className="bg-cyan-600 hover:bg-cyan-500 text-white"
                    >
                      {meetingBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Segment Transcript & Extract Decisions / Commitments
                    </Button>
                  </div>

                  {activeMeeting.summary && (
                    <div className="rounded-xl border border-cyan-500/30 bg-slate-900/80 p-3 space-y-2 text-xs">
                      <div className="font-bold text-cyan-300">Encrypted Meeting Summary</div>
                      <div className="whitespace-pre-wrap text-slate-200">{activeMeeting.summary}</div>

                      {activeMeeting.extractedDecisions.length > 0 && (
                        <div className="pt-2 space-y-1">
                          <div className="font-semibold text-emerald-300">
                            Extracted Decisions (Traceable to Transcript Segments):
                          </div>
                          {activeMeeting.extractedDecisions.map((d) => (
                            <div key={d.id} className="border-l-2 border-emerald-500 pl-2 text-slate-200">
                              {d.decision}{" "}
                              <span className="font-mono text-[10px] text-cyan-300">
                                [sourceSegments: {d.segmentIds.join(", ")}]
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {activeMeeting.extractedRisks.length > 0 && (
                        <div className="pt-2 space-y-1">
                          <div className="font-semibold text-amber-300">Extracted Risks:</div>
                          {activeMeeting.extractedRisks.map((r) => (
                            <div key={r.id} className="border-l-2 border-amber-500 pl-2 text-slate-200">
                              {r.risk}{" "}
                              <span className="font-mono text-[10px] text-cyan-300">
                                [ref: {r.segmentIds.join(", ")}]
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {activeMeeting.segments && activeMeeting.segments.length > 0 && (
                    <div className="space-y-1.5 max-h-[220px] overflow-y-auto">
                      <div className="text-xs font-mono text-slate-400">
                        Searchable Transcript Segments ({activeMeeting.segments.length})
                      </div>
                      {activeMeeting.segments.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px] text-cyan-300">
                            <span>
                              {s.speakerLabel} · [{s.language.toUpperCase()}]
                            </span>
                            <span>id: {s.id}</span>
                          </div>
                          <div className="text-slate-100 mt-0.5">{s.text}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 3: CLOSED-LOOP ACCOUNTABILITY ENGINE ── */}
        <TabsContent value="accountability" className="space-y-4">
          {/* Daily / Weekly Briefing Strip */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                <CalendarClock className="h-4 w-4" />
                Closed-Loop Accountability Briefing ({briefingHorizon.toUpperCase()})
              </div>
              <div className="flex gap-1.5">
                {(["daily", "weekly"] as const).map((h) => (
                  <Button
                    key={h}
                    size="sm"
                    variant={briefingHorizon === h ? "default" : "outline"}
                    onClick={() => setBriefingHorizon(h)}
                    className="h-7 text-xs capitalize"
                  >
                    {h} Briefing
                  </Button>
                ))}
              </div>
            </div>

            {briefing && (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5">
                  <div className="text-slate-400">Total Open</div>
                  <div className="text-lg font-bold text-white">{briefing.counts.totalOpen}</div>
                </div>
                <div className="rounded-xl bg-rose-950/30 border border-rose-500/40 p-2.5">
                  <div className="text-rose-300">Overdue (Open)</div>
                  <div className="text-lg font-bold text-rose-200">{briefing.counts.overdue}</div>
                </div>
                <div className="rounded-xl bg-amber-950/30 border border-amber-500/40 p-2.5">
                  <div className="text-amber-300">Needs Confirm</div>
                  <div className="text-lg font-bold text-amber-200">
                    {briefing.counts.awaitingConfirmation}
                  </div>
                </div>
                <div className="rounded-xl bg-cyan-950/30 border border-cyan-500/40 p-2.5">
                  <div className="text-cyan-300">Due in Window</div>
                  <div className="text-lg font-bold text-cyan-200">{briefing.counts.dueInWindow}</div>
                </div>
                <div className="rounded-xl bg-purple-950/30 border border-purple-500/40 p-2.5">
                  <div className="text-purple-300">Waiting External</div>
                  <div className="text-lg font-bold text-purple-200">
                    {briefing.counts.waitingExternal}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-950/30 border border-emerald-500/40 p-2.5">
                  <div className="text-emerald-300">Verified Closed</div>
                  <div className="text-lg font-bold text-emerald-200">
                    {briefing.counts.recentlyClosed}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Add Commitment + Closed-Loop List */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="text-sm font-bold text-white">Capture New Commitment</div>
              <Input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="What commitment must be tracked?"
                className="bg-slate-900 border-slate-700 text-slate-100"
              />
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Due Date/Time</label>
                  <Input
                    type="datetime-local"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-slate-100 text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Priority</label>
                  <select
                    value={newTaskPriority}
                    onChange={(e) =>
                      setNewTaskPriority(e.target.value as "low" | "medium" | "high" | "critical")
                    }
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-2 text-slate-100"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <Button
                type="button"
                disabled={commitmentBusy}
                onClick={() => void handleCreateCommitment()}
                className="w-full bg-amber-600 hover:bg-amber-500 text-white"
              >
                Create & Sync to CRM Tasks
              </Button>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100 max-h-[520px] overflow-y-auto">
              {commitments.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">
                  No commitments tracked yet. Extract commitments from a meeting or create one on the left.
                </div>
              ) : (
                commitments.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                      c.isOverdue
                        ? "border-rose-500/50 bg-rose-950/20"
                        : c.requiresConfirmation
                          ? "border-amber-500/40 bg-amber-950/15"
                          : "border-slate-800 bg-slate-900/70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-sm text-white">{c.title}</div>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <Badge className="bg-slate-800 text-cyan-300 uppercase">{c.stage}</Badge>
                        {c.isOverdue && (
                          <Badge className="bg-rose-600 text-white">OVERDUE · NOT COMPLETE</Badge>
                        )}
                        {c.linkedTaskId && (
                          <Badge className="bg-emerald-500/20 text-emerald-300">
                            CRM Task Linked
                          </Badge>
                        )}
                      </div>
                    </div>

                    {c.ambiguityNote && (
                      <div className="flex items-center gap-1.5 text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Confirmation needed: {c.ambiguityNote}</span>
                      </div>
                    )}

                    {c.sourceExcerpt && (
                      <div className="text-[11px] text-slate-400 font-mono">
                        Source ({c.sourceType}): &ldquo;{c.sourceExcerpt}&rdquo;{" "}
                        {c.sourceSegmentIds.length > 0 && `[segments: ${c.sourceSegmentIds.join(", ")}]`}
                      </div>
                    )}

                    {c.dueAt && (
                      <div className="text-[11px] text-slate-400 flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Due: {new Date(c.dueAt).toLocaleString()}
                      </div>
                    )}

                    {c.stage !== "closed" && c.stage !== "cancelled" && (
                      <div className="pt-1 space-y-2">
                        <Input
                          value={evidenceDrafts[c.id] ?? ""}
                          onChange={(e) =>
                            setEvidenceDrafts((p) => ({ ...p, [c.id]: e.target.value }))
                          }
                          placeholder="Completion evidence (required to close) or external owner name..."
                          className="h-8 bg-slate-950 border-slate-700 text-xs text-slate-200"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {c.requiresConfirmation && (
                            <Button
                              size="sm"
                              onClick={() => void handleCommitmentAction(c.id, "confirm")}
                              className="h-7 text-xs bg-amber-600 hover:bg-amber-500 text-white"
                            >
                              Confirm & Create CRM Task
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => void handleCommitmentAction(c.id, "complete")}
                            className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                          >
                            Verify & Mark Closed
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCommitmentAction(c.id, "snooze")}
                            className="h-7 text-xs border-slate-700 bg-slate-950 text-slate-200"
                          >
                            Snooze 24h
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCommitmentAction(c.id, "delegate")}
                            className="h-7 text-xs border-slate-700 bg-slate-950 text-slate-200"
                          >
                            Waiting External
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCommitmentAction(c.id, "cancel")}
                            className="h-7 text-xs border-slate-700 bg-slate-950 text-rose-300"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}

                    {c.completionEvidence && (
                      <div className="text-[11px] text-emerald-300 font-mono">
                        ✓ Verified Evidence: {c.completionEvidence}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 4: STRUCTURED PERSONAL MEMORY ENGINE ── */}
        <TabsContent value="memory" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center gap-2 text-sm font-bold text-purple-300">
                <Brain className="h-4 w-4" />
                Store Structured Memory (Encrypted at Rest)
              </div>
              <p className="text-xs text-slate-400">
                Completely independent of AI providers. Model-generated inferences are never silently promoted to confirmed personal facts.
              </p>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Memory Type</label>
                  <select
                    value={memType}
                    onChange={(e) => setMemType(e.target.value as PersonalMemoryType)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="personal_preference">Personal Preference</option>
                    <option value="person_relationship">Person & Relationship</option>
                    <option value="project_organization">Project / Organization</option>
                    <option value="decision_rationale">Decision & Rationale</option>
                    <option value="meeting_episode">Meeting Episode</option>
                    <option value="business_knowledge">Business Knowledge</option>
                    <option value="procedure_workflow">Procedure / Workflow</option>
                    <option value="task_commitment">Task Commitment</option>
                    <option value="pending_question">Pending Question</option>
                    <option value="future_reminder">Future Reminder</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Epistemic Status</label>
                  <select
                    value={memEpistemic}
                    onChange={(e) => setMemEpistemic(e.target.value as EpistemicKind)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="fact">Confirmed Fact</option>
                    <option value="user_instruction">User Instruction</option>
                    <option value="model_summary">Model Summary</option>
                    <option value="inferred">Inferred (Unverified)</option>
                    <option value="unconfirmed_suggestion">Unconfirmed Suggestion</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Access Scope</label>
                  <select
                    value={memScope}
                    onChange={(e) => setMemScope(e.target.value as MemoryAccessScope)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="owner_only">Owner Only (Private)</option>
                    <option value="approved_mcp">Approved MCP Clients</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Retention</label>
                  <select
                    value={memRetention}
                    onChange={(e) => setMemRetention(e.target.value as MemoryRetentionPolicy)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100"
                  >
                    <option value="indefinite">Indefinite</option>
                    <option value="30d">30 Days</option>
                    <option value="90d">90 Days</option>
                    <option value="365d">1 Year</option>
                  </select>
                </div>
              </div>

              <Input
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="Memory title..."
                className="bg-slate-900 border-slate-700 text-slate-100"
              />
              <Textarea
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                rows={3}
                placeholder="Memory details..."
                className="bg-slate-900 border-slate-700 text-slate-100"
              />
              <Button
                type="button"
                disabled={memBusy}
                onClick={() => void handleCreateMemory()}
                className="w-full bg-purple-600 hover:bg-purple-500 text-white"
              >
                Save Structured Memory
              </Button>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2.5 text-slate-100 max-h-[520px] overflow-y-auto">
              {personalMemories.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">
                  No structured Personal Memory items stored yet.
                </div>
              ) : (
                personalMemories.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-slate-100">{m.title}</div>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <Badge className="bg-slate-800 text-purple-300">{m.memoryType}</Badge>
                        <Badge
                          className={
                            m.verifiedByUser
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                          }
                        >
                          {m.epistemicKind} · {m.verifiedByUser ? "VERIFIED" : "UNVERIFIED"}
                        </Badge>
                        <Badge className="bg-slate-800 text-slate-300">{m.accessScope}</Badge>
                      </div>
                    </div>
                    <div className="text-slate-300 whitespace-pre-wrap">{m.content}</div>
                    <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                      <span>
                        Confidence: {Math.round(m.confidence * 100)}% · Retention: {m.retentionPolicy} · Revisions:{" "}
                        {m.correctionHistory.length}
                      </span>
                      <div className="flex items-center gap-2">
                        {!m.verifiedByUser && (
                          <Button
                            size="sm"
                            onClick={() => void handleVerifyMemory(m.id)}
                            className="h-6 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white"
                          >
                            Confirm as Fact
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteMemory(m.id)}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 5: PRIVATE WEB MCP SERVER & MULTI-DEVICE COMPANIONS ── */}
        <TabsContent value="mcp" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <Smartphone className="h-4 w-4" />
                Issue Scoped Remote MCP Credential
              </div>
              <p className="text-xs text-slate-400">
                Connect approved Mobile Companions, Laptop Companions, or Coding Agents via JSON-RPC 2.0 at{" "}
                <code className="text-cyan-300">POST /api/v1/mcp</code>. Cloud VPS never controls a local laptop without an explicitly installed local companion.
              </p>

              <Input
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                placeholder="Device / Client Name..."
                className="bg-slate-900 border-slate-700 text-slate-100"
              />

              <select
                value={mcpClientType}
                onChange={(e) =>
                  setMcpClientType(
                    e.target.value as "laptop" | "mobile" | "coding_agent" | "web_connector"
                  )
                }
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
              >
                <option value="laptop">Laptop Local Companion</option>
                <option value="mobile">Mobile Companion (Background Capture & Voice)</option>
                <option value="coding_agent">Coding Agent / IDE MCP</option>
                <option value="web_connector">Web Connector</option>
              </select>

              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-slate-300">Permission Scopes:</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(availableMcpScopes.length > 0
                    ? availableMcpScopes
                    : [
                        "knowledge:read",
                        "knowledge:write",
                        "memory:read",
                        "meetings:read",
                        "projects:read",
                        "commitments:read",
                        "commitments:write",
                        "reports:write",
                      ]
                  ).map((sc) => (
                    <label key={sc} className="flex items-center gap-1.5 font-mono text-[11px]">
                      <input
                        type="checkbox"
                        checked={selectedMcpScopes.includes(sc)}
                        onChange={(e) =>
                          setSelectedMcpScopes((prev) =>
                            e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc)
                          )
                        }
                      />
                      <span>{sc}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Button
                type="button"
                disabled={mcpBusy}
                onClick={() => void handleIssueMcp()}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                Generate Per-Device MCP Token
              </Button>

              {newlyIssuedToken && (
                <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/30 p-3 space-y-1.5 text-xs">
                  <div className="font-bold text-emerald-300">
                    Copy Token Now (Shown Once Only):
                  </div>
                  <code className="block break-all font-mono text-[11px] text-white bg-slate-950 p-2 rounded">
                    {newlyIssuedToken}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(newlyIssuedToken);
                      toast.success("MCP token copied.");
                    }}
                    className="h-7 text-xs"
                  >
                    <Copy className="h-3 w-3 mr-1" />
                    Copy Bearer Token
                  </Button>
                </div>
              )}
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="text-sm font-bold text-white">
                Registered Multi-Device MCP Clients (Instant Revocation)
              </div>
              {mcpCredentials.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">
                  No MCP client tokens issued yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {mcpCredentials.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 font-bold text-slate-100">
                          <span>{c.name}</span>
                          <Badge className="bg-slate-800 text-cyan-300 font-mono text-[10px]">
                            {c.clientType}
                          </Badge>
                          <Badge
                            className={
                              c.status === "active"
                                ? "bg-emerald-500/20 text-emerald-300 text-[10px]"
                                : "bg-rose-500/20 text-rose-300 text-[10px]"
                            }
                          >
                            {c.status.toUpperCase()}
                          </Badge>
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          Prefix: {c.tokenPrefix}… · Scopes: {c.scopes.join(", ")} · Rate:{" "}
                          {c.rateLimitPerMin}/min
                        </div>
                      </div>
                      {c.status === "active" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleRevokeMcp(c.id)}
                          className="h-7 text-xs border-rose-500/40 text-rose-300 hover:bg-rose-950/50"
                        >
                          Revoke Access
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 6: HARDWARE CIRCUIT HUD, 3D GLOBE & DELIVERABLES ── */}
        <TabsContent value="workstation" className="space-y-6">
          <HolographicCircuitHud
            schematic={activeSchematic}
            onSelectMcu={setMcuId}
            onSelectPeripheral={setPeripheralId}
            copiedCode={copiedCode}
            onCopyCode={() => {
              void navigator.clipboard?.writeText(activeSchematic.firmwareCode);
              setCopiedCode(true);
              window.setTimeout(() => setCopiedCode(false), 1800);
            }}
            onDownloadIno={() =>
              downloadText(
                `${activeSchematic.id}.ino`,
                activeSchematic.firmwareCode,
                "text/plain;charset=utf-8"
              )
            }
          />

          <InteractiveHoloGlobe
            route={activeRoute}
            onChangeOrigin={setOriginCode}
            onChangeDestination={setDestinationCode}
          />

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <FileText className="h-4 w-4" />
                Autonomous Deliverable Synthesizer
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={docFormat}
                  onChange={(e) => {
                    const fmt = e.target.value as DeliverableFormat;
                    setDocFormat(fmt);
                    setGeneratedDoc(buildAutonomousDeliverable({ format: fmt, topic: docTopic }));
                  }}
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs text-slate-100"
                >
                  <option value="executive-report">Executive Brief (.md)</option>
                  <option value="roadmap-csv">Spreadsheet Roadmap (.csv)</option>
                  <option value="slide-deck">Slide Deck (.md)</option>
                </select>
                <Input
                  value={docTopic}
                  onChange={(e) => {
                    setDocTopic(e.target.value);
                    setGeneratedDoc(
                      buildAutonomousDeliverable({ format: docFormat, topic: e.target.value })
                    );
                  }}
                  className="h-8 w-64 bg-slate-900 border-slate-700 text-xs text-slate-100"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    downloadText(
                      generatedDoc.filename,
                      generatedDoc.content,
                      generatedDoc.mimeType
                    )
                  }
                  className="h-8 bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                >
                  <Download className="h-3.5 w-3.5 mr-1" />
                  Download {generatedDoc.filename}
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 7: PRIVACY EXPORT, DELETION & PROVIDER INDEPENDENCE ── */}
        <TabsContent value="privacy" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center gap-2 text-sm font-bold text-teal-300">
                <ShieldCheck className="h-4 w-4" />
                Data Portability & Policy Deletion
              </div>
              <p className="text-xs text-slate-400">
                Export all decrypted owner-scoped memories, meeting records, commitments, and knowledge documents as JSON, or permanently purge Personal Intelligence data.
              </p>

              <Button
                type="button"
                disabled={privacyBusy}
                onClick={() => void handleExportBundle()}
                className="bg-teal-600 hover:bg-teal-500 text-white text-xs"
              >
                <Download className="h-4 w-4 mr-1.5" />
                Export Complete Personal Intelligence Archive (.json)
              </Button>

              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-rose-300">
                  Right-to-Erasure (Purge Personal Intelligence Vault)
                </div>
                <Input
                  value={purgePhrase}
                  onChange={(e) => setPurgePhrase(e.target.value)}
                  placeholder="Type DELETE_MY_PERSONAL_INTELLIGENCE to confirm"
                  className="bg-slate-900 border-slate-700 text-xs text-slate-100 font-mono"
                />
                <Button
                  type="button"
                  disabled={privacyBusy || purgePhrase !== "DELETE_MY_PERSONAL_INTELLIGENCE"}
                  onClick={() => void handlePurgePersonalData()}
                  className="bg-rose-600 hover:bg-rose-500 text-white text-xs"
                >
                  Permanently Delete My Personal Intelligence Data
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-slate-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
                  <KeyRound className="h-4 w-4" />
                  Provider-Independent Inference Layer
                </div>
                <Link
                  href="/admin/ai-providers"
                  className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline"
                >
                  Manage Encrypted Keys
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
              <p className="text-xs text-slate-400">
                Switching or disabling any LLM provider below never modifies or erases your Personal Memory, Meeting Transcripts, Knowledge Hub, or Accountability Commitments.
              </p>
              <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
                {providers.slice(0, 8).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-200">{p.name}</span>
                    <Badge
                      className={
                        p.ready
                          ? "bg-emerald-500/20 text-emerald-300 text-[10px]"
                          : "bg-slate-800 text-slate-400 text-[10px]"
                      }
                    >
                      {p.ready ? "CONFIGURED" : "AWAITING KEY"}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ── TAB 8: KNOWLEDGE LIBRARY & TRUST-BOUNDARY RAG ── */}
        <TabsContent value="knowledge_rag" className="space-y-4">
          <KnowledgeRagConsolePanel />
        </TabsContent>

        {/* ── TAB 9: CENTRAL ORCHESTRATOR, 13 SPECIALISTS, SKILLS & CODING WORKSPACE ── */}
        <TabsContent value="orchestrator" className="space-y-4">
          <OrchestratorSkillsCodingPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
