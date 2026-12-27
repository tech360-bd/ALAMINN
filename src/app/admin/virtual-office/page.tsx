"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/admin/page-primitives";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Bot,
  Mic,
  Send,
  Building2,
  GitBranch,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Activity,
  Cpu,
  RefreshCw,
  FolderGit2,
  Terminal,
  Volume2,
  VolumeX,
  Layers,
  Sparkles,
} from "lucide-react";
import AloHuman, { type AloHumanState } from "@/components/alamin-ai/AloHuman";
import {
  detectLanguage,
  pickVoiceForLanguage,
  speechLangFor,
  type AssistantLanguage,
} from "@/lib/alamin-ai/language";

type Department = {
  id: string;
  code: string;
  name: string;
  nameBn: string;
  headSpecialist: string;
  summary: string;
  activeTasks: number;
  health: string;
  kpis: { label: string; value: string | number }[];
  quickActions: { id: string; label: string; labelBn: string; risk: string }[];
};

type Task = {
  id: string;
  departmentId: string;
  title: string;
  titleBn: string;
  description: string;
  assignedAgent: string;
  riskLevel: string;
  status: string;
  progressPercent: number;
  planSteps: string[];
  executionLogs: { timestamp: string; stage: string; message: string }[];
  requiresApproval: boolean;
  createdAt: string;
};

type GitHubRepo = {
  name: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  description: string;
  pushedAt: string;
  url: string;
};

export default function VirtualOfficeDashboardPage() {
  const [mode, setMode] = useState<"visual" | "operations">("visual");
  const [selectedDept, setSelectedDept] = useState<string>("executive");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    departments: Department[];
    tasks: Task[];
    github: { repositories: GitHubRepo[]; currentRepoHealth: any };
  } | null>(null);

  // Bahar AI Assistant & Voice States
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatarState, setAvatarState] = useState<AloHumanState>("idle");
  const [speakOn, setSpeakOn] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const [conversation, setConversation] = useState<{ role: "user" | "bahar"; text: string; time: string }[]>([
    {
      role: "bahar",
      text: "আসসালামু আলাইকুম। আমি বাহার (Bahar AI) — ALAMINN ভার্চুয়াল অফিসের সেন্ট্রাল এক্সিকিউটিভ অ্যাসিস্ট্যান্ট। আমি আপনাকে কিভাবে সাহায্য করতে পারি? (যেকোনো ডিপার্টমেন্টের কাজ বা গিটহাব অডিটের নির্দেশ দিতে পারেন)",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  const loadOfficeState = useCallback(async () => {
    try {
      const res = await adminFetch<NonNullable<typeof data>>("/api/v1/admin/virtual-office");
      if (res?.data) {
        setData(res.data);
      }
    } catch {
      toast.error("Failed to load Virtual Office telemetry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOfficeState();
  }, [loadOfficeState]);

  // Voice Speech Output (Natural Human-like Bangla & English)
  const speakBaharReply = useCallback(
    (text: string) => {
      if (!speakOn || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const clean = text
        .replace(/[*#_`>|[\]()]/g, " ")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!clean) return;

      const u = new SpeechSynthesisUtterance(clean.slice(0, 600));
      const lang: AssistantLanguage = detectLanguage(clean) === "bn" ? "bn" : "en";
      u.lang = speechLangFor(lang);
      const voice = pickVoiceForLanguage(window.speechSynthesis.getVoices(), lang);
      if (voice) u.voice = voice as SpeechSynthesisVoice;

      u.rate = lang === "bn" ? 0.95 : 1.0;
      u.pitch = 1.02;

      setAvatarState("speaking");
      u.onend = () => setAvatarState("idle");
      u.onerror = () => setAvatarState("idle");
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    },
    [speakOn],
  );

  // Send Command to Bahar AI Core
  const sendCommand = async (cmdText: string) => {
    const text = cmdText.trim();
    if (!text || busy) return;

    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setConversation((prev) => [...prev, { role: "user", text, time }]);
    setInput("");
    setBusy(true);
    setAvatarState("thinking");

    try {
      const res = await adminFetch<{ reply: string; replyBn?: string; departmentId?: string }>("/api/v1/admin/virtual-office", {
        method: "POST",
        body: JSON.stringify({ message: text, departmentId: selectedDept }),
      });

      if (res?.data) {
        const replyText = res.data.replyBn || res.data.reply;
        setConversation((prev) => [...prev, { role: "bahar", text: replyText, time }]);
        if (res.data.departmentId) setSelectedDept(res.data.departmentId);
        speakBaharReply(replyText);
        void loadOfficeState();
      }
    } catch {
      toast.error("Bahar AI was unable to execute the command.");
    } finally {
      setBusy(false);
      if (!speakOn) setAvatarState("idle");
    }
  };

  // Live Microphone Input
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
      toast.error("Voice input is not supported in this browser.");
      return;
    }

    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = "bn-BD";
    rec.continuous = false;
    rec.interimResults = false;
    setAvatarState("listening");
    setIsListening(true);

    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      setIsListening(false);
      if (transcript) void sendCommand(transcript);
    };
    rec.onend = () => {
      setIsListening(false);
      setAvatarState((s) => (s === "listening" ? "idle" : s));
    };
    rec.onerror = () => {
      setIsListening(false);
      setAvatarState("idle");
    };
    try {
      rec.start();
    } catch {
      setIsListening(false);
      setAvatarState("idle");
    }
  };

  const activeDepartment = data?.departments.find((d) => d.id === selectedDept) || data?.departments[0];
  const activeTasks = data?.tasks.filter((t) => t.departmentId === selectedDept) || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="ALAMINN Virtual AI Office"
        subtitle="Bahar AI (বাহার) — Unified Autonomous Super Admin Operating System & Digital Headquarters"
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-1 text-xs">
              <button
                type="button"
                onClick={() => setMode("visual")}
                className={`rounded-md px-3 py-1 font-medium transition-colors ${
                  mode === "visual" ? "bg-cyan-500 text-black" : "text-slate-400 hover:text-white"
                }`}
              >
                Visual Office
              </button>
              <button
                type="button"
                onClick={() => setMode("operations")}
                className={`rounded-md px-3 py-1 font-medium transition-colors ${
                  mode === "operations" ? "bg-cyan-500 text-black" : "text-slate-400 hover:text-white"
                }`}
              >
                Operations Grid
              </button>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadOfficeState()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        }
      />

      {/* ── CENTRAL OFFICE TOP HUD (3D / 2D Avatar + Live Voice Interaction) ── */}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card className="border-slate-800 bg-slate-950/80">
          <CardHeader className="p-4 pb-2 text-center">
            <CardTitle className="text-base text-cyan-300">Bahar AI Digital Human</CardTitle>
            <CardDescription className="text-xs">
              Status: <span className="font-semibold text-emerald-400 capitalize">{avatarState}</span> · Zero GPU
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <div className="mx-auto max-w-[280px]">
              <AloHuman state={avatarState} />
            </div>
            <div className="mt-3 flex items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSpeakOn((v) => !v)}
                className="text-xs"
              >
                {speakOn ? <Volume2 className="mr-1 h-3.5 w-3.5 text-cyan-400" /> : <VolumeX className="mr-1 h-3.5 w-3.5 text-slate-500" />}
                Voice: {speakOn ? "ON" : "OFF"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void sendCommand("আমাদের ALAMINN-এর সব GitHub repository পরীক্ষা করো")}
                variant="secondary"
                className="text-xs text-cyan-200"
              >
                <FolderGit2 className="mr-1 h-3.5 w-3.5" />
                Audit Repos
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* ── Command Feed & Real Voice Console ── */}
        <Card className="flex flex-col border-slate-800 bg-slate-950/80">
          <CardHeader className="p-4 pb-2 border-b border-slate-800 flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base text-white">Autonomous Command Center</CardTitle>
              <CardDescription className="text-xs">
                Speak or type natural Bangla/English instructions. Bahar coordinates real tasks across 9 departments.
              </CardDescription>
            </div>
            <Badge variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-300 text-[11px]">
              CAGE Governance: L0-L4 Active
            </Badge>
          </CardHeader>

          <CardContent className="flex-1 p-4 flex flex-col justify-between space-y-4">
            <div className="h-[220px] overflow-y-auto space-y-3 pr-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              {conversation.map((msg, i) => (
                <div
                  key={i}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                      msg.role === "user"
                        ? "bg-cyan-500 text-black font-medium"
                        : "border border-slate-700 bg-slate-800/90 text-slate-100 whitespace-pre-wrap"
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className="mt-1 text-[10px] text-slate-500">{msg.time}</span>
                </div>
              ))}
              {busy && (
                <div className="text-xs text-cyan-400 animate-pulse">
                  Bahar AI is reasoning and executing authorized workflow...
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendCommand(input);
              }}
              className="flex gap-2"
            >
              <Button
                type="button"
                onClick={toggleMic}
                variant="outline"
                className={`${
                  isListening
                    ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-300"
                    : "border-slate-700 bg-slate-900 text-slate-200"
                }`}
                title="বাংলায় কথা বলুন"
              >
                <Mic className="h-4 w-4" />
                {isListening ? "শুনছি..." : ""}
              </Button>

              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="বাহার, আমাদের ALAMINN-এর সব GitHub repository পরীক্ষা করো..."
                className="flex-1 border-slate-700 bg-slate-900 text-white placeholder:text-slate-500"
              />

              <Button type="submit" disabled={busy || !input.trim()} className="bg-cyan-500 text-black hover:bg-cyan-400">
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* ── DEPARTMENT NAVIGATION ROOMS ── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Building2 className="h-5 w-5 text-cyan-400" />
            9 Unified Department Workspaces
          </h2>
          <span className="text-xs text-slate-400">Select room to focus operational context</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
          {data?.departments.map((dept) => {
            const isSelected = dept.id === selectedDept;
            return (
              <button
                key={dept.id}
                type="button"
                onClick={() => setSelectedDept(dept.id)}
                className={`flex flex-col rounded-xl border p-3 text-left transition-all ${
                  isSelected
                    ? "border-cyan-500 bg-cyan-950/40 shadow-lg shadow-cyan-500/10"
                    : "border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-wider text-cyan-400">{dept.code}</span>
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                </div>
                <p className="mt-2 text-xs font-semibold text-white line-clamp-1">{dept.name}</p>
                <p className="text-[10px] text-slate-400 line-clamp-1">{dept.nameBn}</p>
                <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[10px] text-slate-400">
                  <span>Tasks</span>
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {dept.activeTasks}
                  </Badge>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── SELECTED DEPARTMENT OPERATIONAL VIEW ── */}
      {activeDepartment && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Department Overview & Quick Delegations */}
          <Card className="border-slate-800 bg-slate-950/80 lg:col-span-1">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <Badge variant="outline" className="text-xs text-cyan-300 border-cyan-500/30">
                  {activeDepartment.code} Workspace
                </Badge>
                <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px]">
                  Optimal
                </Badge>
              </div>
              <CardTitle className="mt-2 text-lg text-white">{activeDepartment.name}</CardTitle>
              <CardDescription className="text-xs">{activeDepartment.summary}</CardDescription>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-slate-300">Key Department Indicators</p>
                <div className="grid grid-cols-3 gap-2">
                  {activeDepartment.kpis.map((kpi, idx) => (
                    <div key={idx} className="rounded bg-slate-800/60 p-2 text-center">
                      <p className="text-[10px] text-slate-400">{kpi.label}</p>
                      <p className="text-xs font-bold text-white mt-0.5">{kpi.value}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-300">Authorized Action Delegations</p>
                <div className="space-y-1.5">
                  {activeDepartment.quickActions.map((qa) => (
                    <Button
                      key={qa.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void sendCommand(qa.labelBn)}
                      className="w-full justify-between text-xs border-slate-800 hover:bg-slate-900 text-slate-200"
                    >
                      <span className="line-clamp-1">{qa.label}</span>
                      <Badge variant="secondary" className="text-[10px] ml-2">
                        {qa.risk}
                      </Badge>
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Real Workstream: Tasks & GitHub Activity */}
          <Card className="border-slate-800 bg-slate-950/80 lg:col-span-2">
            <CardHeader className="p-4 pb-2 flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base text-white">Active Operational Workstreams</CardTitle>
                <CardDescription className="text-xs">
                  Real tasks orchestrated by Bahar AI. No simulated cards.
                </CardDescription>
              </div>
              {selectedDept === "engineering" && (
                <Badge variant="outline" className="border-cyan-500/40 text-cyan-300 text-xs">
                  GitHub Connected: tech360-bd
                </Badge>
              )}
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              {activeTasks.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  No active tasks in this department room. Delegate a command via Bahar AI.
                </div>
              ) : (
                activeTasks.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary" className="text-[10px]">
                            {t.riskLevel}
                          </Badge>
                          <h4 className="text-sm font-semibold text-white">{t.title}</h4>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{t.description}</p>
                      </div>
                      <Badge
                        className={
                          t.status === "completed"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-xs"
                            : "bg-cyan-500/10 text-cyan-400 border-cyan-500/30 text-xs"
                        }
                      >
                        {t.status}
                      </Badge>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>Execution Progress</span>
                        <span>{t.progressPercent}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-cyan-500 transition-all"
                          style={{ width: `${t.progressPercent}%` }}
                        />
                      </div>
                    </div>

                    {t.executionLogs.length > 0 && (
                      <div className="rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-300 space-y-1">
                        {t.executionLogs.slice(-2).map((log, idx) => (
                          <p key={idx} className="line-clamp-1">
                            <span className="text-cyan-400">[{log.stage}]</span> {log.message}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {/* GitHub Live Status for Engineering */}
              {selectedDept === "engineering" && data?.github && (
                <div className="mt-4 rounded-xl border border-cyan-500/20 bg-cyan-950/10 p-4 space-y-3">
                  <h4 className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                    <FolderGit2 className="h-4 w-4" />
                    Indexed Repositories under tech360-bd
                  </h4>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.github.repositories.map((repo) => (
                      <div
                        key={repo.name}
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-1"
                      >
                        <p className="text-xs font-medium text-white">{repo.fullName}</p>
                        <p className="text-[11px] text-slate-400 line-clamp-1">{repo.description}</p>
                        <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
                          <span>Branch: {repo.defaultBranch}</span>
                          <span className="text-emerald-400">Synced</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
