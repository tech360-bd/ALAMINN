"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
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
  type DeliverableFormat,
  type MicrocontrollerId,
  type PeripheralId,
} from "@/lib/ai/alamin-ai-modules";
import PublicChat from "@/components/alamin-ai/PublicChat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  Globe2,
  Lock,
  ShieldCheck,
  Sparkles,
  Volume2,
  Zap,
} from "lucide-react";

const DEMO_TRACE = [
  {
    id: "t1",
    name: "personal_intelligence.memory_gate (`alaminn-agent`)",
    latencyMs: 6,
    detail: "Verified RBAC session, encrypted Personal Memory scope, and Emergency Stop gate.",
  },
  {
    id: "t2",
    name: "meeting_and_accountability.provenance_check",
    latencyMs: 11,
    detail: "Linked decisions and commitments to exact transcript segment IDs (no hidden CoT).",
  },
  {
    id: "t3",
    name: "provider_gateway.failover_router",
    latencyMs: 142,
    detail: "Provider-independent execution: switching LLM models never alters Personal Memory.",
  },
];

export default function PublicAlaminAiShowcasePage() {
  const [hudState, setHudState] = useState<AlaminHudState>("standby");
  const [bars, setBars] = useState<number[]>([22, 36, 54, 72, 88, 72, 54, 36, 22]);
  const [mcuId, setMcuId] = useState<MicrocontrollerId>("esp32-devkit");
  const [peripheralId, setPeripheralId] = useState<PeripheralId>("dht11");
  const [copied, setCopied] = useState<boolean>(false);

  const [originCode, setOriginCode] = useState<string>("DAC");
  const [destinationCode, setDestinationCode] = useState<string>("LHR");

  const [docFormat, setDocFormat] = useState<DeliverableFormat>("roadmap-csv");
  const [docTopic, setDocTopic] = useState<string>("Alamin AI Cloud Server Rollout");

  const schematic = buildCircuitSchematic(mcuId, peripheralId);
  const route = computeGreatCircleRoute(originCode, destinationCode);
  const deliverable = buildAutonomousDeliverable({ format: docFormat, topic: docTopic });

  useEffect(() => {
    const id = window.setInterval(() => {
      setBars(
        Array.from({ length: 9 }, (_, idx) => {
          const weight = 1 - Math.abs(4 - idx) * 0.13;
          const base = hudState === "muted" ? 14 : 28 + Math.random() * 62;
          return Math.round(base * weight);
        })
      );
    }, 140);
    return () => window.clearInterval(id);
  }, [hudState]);

  const downloadFile = (filename: string, content: string, mime: string) => {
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

  const hudMeta = HUD_STATE_META[hudState];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pt-24 pb-20 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Hero Command Banner */}
        <div
          className={`rounded-3xl border bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-6 sm:p-8 transition-all duration-300 ${hudMeta.ringClass}`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-3 py-1 text-xs font-mono text-cyan-300">
                <Zap className="h-3.5 w-3.5" />
                ALAMIN AI · PERSONAL INTELLIGENCE &amp; LIFE OPERATING SYSTEM
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
                Alamin AI Personal Intelligence OS
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                A persistent, privacy-preserving Personal Intelligence Operating System built inside
                ALAMINN: structured encrypted memory, consent-verified Bangla/English Meeting
                Intelligence, closed-loop Accountability, scoped Remote MCP access across mobile and
                laptop companions, and Safe Agent Execution Timelines.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/admin/alamin-ai">
                  <Button className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold">
                    <Lock className="h-4 w-4 mr-1.5" />
                    Launch Authenticated Command Center
                    <ArrowRight className="h-4 w-4 ml-1.5" />
                  </Button>
                </Link>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(["standby", "listening", "thinking", "executing", "muted"] as AlaminHudState[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setHudState(st)}
                        className={`rounded-full px-2.5 py-1 font-mono uppercase border transition-colors ${
                          hudState === st
                            ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                            : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-start lg:items-end gap-3">
              <Badge className={`font-mono text-xs border ${hudMeta.badgeClass}`}>
                {hudMeta.label}
              </Badge>
              <AlaminFftWaveform bars={bars} state={hudState} />
              <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
                <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                9-Bar Live Frequency Core · Interactive Preview
              </div>
            </div>
          </div>
        </div>

        {/* Safe Agent Execution Timeline Preview */}
        <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/70 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-mono font-semibold text-cyan-200">
              <Activity className="h-4 w-4 text-cyan-400" />
              Safe Agent Execution Timeline (Auditable · Zero Private CoT Exposure)
            </div>
            <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[11px]">
              APPROVAL-GATED · RBAC VERIFIED
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {DEMO_TRACE.map((step) => (
              <div
                key={step.id}
                className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    {step.name}
                  </span>
                  <span className="text-cyan-300">[{step.latencyMs}ms]</span>
                </div>
                <p className="text-xs text-slate-400">{step.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Live Modules */}
        <Tabs defaultValue="circuit" className="space-y-5">
          <TabsList className="flex flex-wrap h-auto gap-2 bg-slate-900/90 p-1.5 rounded-xl border border-slate-800">
            <TabsTrigger value="circuit" className="gap-1.5 text-xs sm:text-sm">
              <Cpu className="h-4 w-4 text-purple-400" />
              1. Holographic Circuit Assembler
            </TabsTrigger>
            <TabsTrigger value="globe" className="gap-1.5 text-xs sm:text-sm">
              <Globe2 className="h-4 w-4 text-cyan-400" />
              2. 3D HoloGlobe & Flight Radar
            </TabsTrigger>
            <TabsTrigger value="docs" className="gap-1.5 text-xs sm:text-sm">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
              3. Autonomous Document Architect
            </TabsTrigger>
          </TabsList>

          <TabsContent value="circuit">
            <HolographicCircuitHud
              schematic={schematic}
              onSelectMcu={setMcuId}
              onSelectPeripheral={setPeripheralId}
              copiedCode={copied}
              onCopyCode={() => {
                void navigator.clipboard?.writeText(schematic.firmwareCode);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
              onDownloadIno={() =>
                downloadFile(
                  `${schematic.id}.ino`,
                  schematic.firmwareCode,
                  "text/plain;charset=utf-8"
                )
              }
            />
          </TabsContent>

          <TabsContent value="globe">
            <InteractiveHoloGlobe
              route={route}
              onChangeOrigin={setOriginCode}
              onChangeDestination={setDestinationCode}
            />
          </TabsContent>

          <TabsContent value="docs">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                  <Sparkles className="h-4 w-4" />
                  Instant Deliverable Synthesizer
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-300 font-semibold">Format</label>
                  <select
                    value={docFormat}
                    onChange={(e) => setDocFormat(e.target.value as DeliverableFormat)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="roadmap-csv">Spreadsheet Roadmap (.csv)</option>
                    <option value="executive-report">Executive Strategy Brief (.md)</option>
                    <option value="slide-deck">Presentation Slide Deck (.md)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-300 font-semibold">Topic</label>
                  <Input
                    value={docTopic}
                    onChange={(e) => setDocTopic(e.target.value)}
                    className="bg-slate-950 border-slate-700 text-slate-100"
                  />
                </div>
                <Button
                  onClick={() =>
                    downloadFile(deliverable.filename, deliverable.content, deliverable.mimeType)
                  }
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  <Download className="h-4 w-4 mr-1.5" />
                  Download {deliverable.filename}
                </Button>
              </div>

              <div className="lg:col-span-2">
                {deliverable.previewRows ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-900 text-cyan-300 font-mono">
                        <tr>
                          {deliverable.previewRows[0]?.map((h, i) => (
                            <th key={i} className="px-3 py-2 border-b border-slate-800">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-200">
                        {deliverable.previewRows.slice(1).map((r, ri) => (
                          <tr key={ri}>
                            {r.map((c, ci) => (
                              <td key={ci} className="px-3 py-2">
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-[340px] overflow-y-auto">
                    {deliverable.content}
                  </pre>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>

        {/* Live public assistant — 3D digital human + real backend chat */}
        <PublicChat />

        {/* Architecture & Cloud Security Footer */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              100% clean-room TypeScript/Next.js architecture · Encrypted server-side provider vault · Single canonical <code className="text-cyan-300">alaminn-agent</code> identity.
            </span>
          </div>
          <Link href="/admin/alamin-ai" className="text-cyan-400 hover:underline font-medium shrink-0">
            Sign in to Admin Workstation →
          </Link>
        </div>
      </div>
    </div>
  );
}
