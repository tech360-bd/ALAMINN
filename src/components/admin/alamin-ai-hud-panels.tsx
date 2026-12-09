"use client";

import React, { useEffect, useRef } from "react";
import {
  AVAILABLE_MCUS,
  AVAILABLE_PERIPHERALS,
  GLOBAL_GEO_HUBS,
  type CircuitSchematic,
  type FlightRouteMetrics,
  type MicrocontrollerId,
  type PeripheralId,
} from "@/lib/ai/alamin-ai-modules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Download,
  Globe2,
  MapPin,
  Plane,
  Zap,
} from "lucide-react";

// ─── 1. Dynamic Glow State & 9-Bar Real-Time FFT Audio Waveform ──────────────

export type AlaminHudState = "standby" | "listening" | "thinking" | "executing" | "muted";

export const HUD_STATE_META: Record<
  AlaminHudState,
  {
    label: string;
    ringClass: string;
    badgeClass: string;
    barColor: string;
    glowColor: string;
  }
> = {
  standby: {
    label: "STANDBY · READY",
    ringClass: "border-amber-400/50 shadow-[0_0_28px_rgba(251,191,36,0.28)]",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-400/40",
    barColor: "#fbbf24",
    glowColor: "rgba(251,191,36,0.45)",
  },
  listening: {
    label: "CAPTURING VOICE · LIVE FFT",
    ringClass: "border-cyan-400/70 shadow-[0_0_34px_rgba(34,211,238,0.42)]",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-400/40",
    barColor: "#22d3ee",
    glowColor: "rgba(34,211,238,0.6)",
  },
  thinking: {
    label: "ALAMIN AI REASONING",
    ringClass: "border-purple-400/70 shadow-[0_0_34px_rgba(192,132,252,0.42)]",
    badgeClass: "bg-purple-500/15 text-purple-300 border-purple-400/40",
    barColor: "#c084fc",
    glowColor: "rgba(192,132,252,0.55)",
  },
  executing: {
    label: "EXECUTING MODULE / TOOL",
    ringClass: "border-emerald-400/70 shadow-[0_0_34px_rgba(52,211,153,0.42)]",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-400/40",
    barColor: "#34d399",
    glowColor: "rgba(52,211,153,0.55)",
  },
  muted: {
    label: "VOICE MUTED",
    ringClass: "border-rose-400/50 shadow-[0_0_24px_rgba(251,113,133,0.28)]",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-400/40",
    barColor: "#fb7185",
    glowColor: "rgba(251,113,133,0.4)",
  },
};

export function AlaminFftWaveform({
  bars,
  state,
}: {
  bars: number[];
  state: AlaminHudState;
}) {
  const meta = HUD_STATE_META[state];
  const normalized = bars.length === 9 ? bars : [18, 28, 42, 58, 72, 58, 42, 28, 18];

  return (
    <div
      className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/80 border border-slate-800/90"
      aria-label={`Audio spectrum visualizer: ${meta.label}`}
    >
      {normalized.map((val, idx) => {
        const clamped = Math.max(12, Math.min(100, val));
        return (
          <span
            key={idx}
            className="w-1.5 rounded-full transition-all duration-75"
            style={{
              height: `${Math.round((clamped / 100) * 28)}px`,
              backgroundColor: meta.barColor,
              boxShadow: `0 0 8px ${meta.glowColor}`,
            }}
          />
        );
      })}
    </div>
  );
}

// ─── 2. Holographic Hardware Assembler & Animated SVG Circuit HUD ────────────

export function HolographicCircuitHud({
  schematic,
  onSelectMcu,
  onSelectPeripheral,
  copiedCode,
  onCopyCode,
  onDownloadIno,
}: {
  schematic: CircuitSchematic;
  onSelectMcu: (id: MicrocontrollerId) => void;
  onSelectPeripheral: (id: PeripheralId) => void;
  copiedCode: boolean;
  onCopyCode: () => void;
  onDownloadIno: () => void;
}) {
  const rowHeight = 46;
  const topPad = 42;
  const maxPins = Math.max(schematic.peripheral.pins.length, schematic.mcu.pins.length);
  const svgHeight = Math.max(210, topPad * 2 + maxPins * rowHeight);

  return (
    <div className="space-y-4">
      {/* Selector toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-cyan-500/25 bg-slate-950/70 p-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
            Microcontroller Board
          </label>
          <select
            value={schematic.mcu.id}
            onChange={(e) => onSelectMcu(e.target.value as MicrocontrollerId)}
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            {AVAILABLE_MCUS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.logicVoltage})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-purple-500/25 bg-slate-950/70 p-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-purple-300 mb-1.5">
            Sensor / Actuator Module
          </label>
          <select
            value={schematic.peripheral.id}
            onChange={(e) => onSelectPeripheral(e.target.value as PeripheralId)}
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            {AVAILABLE_PERIPHERALS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Interactive Glassmorphic SVG Pinout Canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-4 shadow-[0_0_40px_rgba(6,182,212,0.12)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <span className="text-sm font-semibold text-slate-100">{schematic.title}</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge className="bg-cyan-500/15 text-cyan-300 border border-cyan-500/40">
              Logic: {schematic.mcu.logicVoltage}
            </Badge>
            <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
              {schematic.wires.length} Active Traces
            </Badge>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 760 ${svgHeight}`}
            className="w-full min-w-[620px] select-none"
            role="img"
            aria-label={`Animated circuit pinout diagram for ${schematic.title}`}
          >
            <defs>
              <pattern id="alaminHudGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.08)"
                  strokeWidth="1"
                />
              </pattern>
              <filter id="neonGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <rect width="760" height={svgHeight} rx="14" fill="url(#alaminHudGrid)" />

            {/* Left Component Card: Peripheral */}
            <rect
              x="24"
              y="20"
              width="220"
              height={svgHeight - 40}
              rx="12"
              fill="rgba(15, 23, 42, 0.92)"
              stroke="rgba(168, 85, 247, 0.55)"
              strokeWidth="1.5"
            />
            <text x="40" y="46" fill="#e9d5ff" fontSize="12" fontWeight="700">
              PERIPHERAL MODULE
            </text>
            <text x="40" y="64" fill="#94a3b8" fontSize="11">
              {schematic.peripheral.operatingVoltage}
            </text>

            {schematic.peripheral.pins.map((pin, idx) => {
              const py = topPad + 48 + idx * rowHeight;
              return (
                <g key={`p-${pin}`}>
                  <rect
                    x="130"
                    y={py - 13}
                    width="102"
                    height="26"
                    rx="6"
                    fill="rgba(30, 41, 59, 0.95)"
                    stroke="rgba(148, 163, 184, 0.35)"
                  />
                  <text
                    x="222"
                    y={py + 4}
                    textAnchor="end"
                    fill="#f8fafc"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {pin}
                  </text>
                  <circle cx="244" cy={py} r="5.5" fill="#c084fc" />
                </g>
              );
            })}

            {/* Right Component Card: Microcontroller */}
            <rect
              x="516"
              y="20"
              width="220"
              height={svgHeight - 40}
              rx="12"
              fill="rgba(15, 23, 42, 0.92)"
              stroke="rgba(34, 211, 238, 0.55)"
              strokeWidth="1.5"
            />
            <text x="532" y="46" fill="#a5f3fc" fontSize="12" fontWeight="700">
              MICROCONTROLLER
            </text>
            <text x="532" y="64" fill="#94a3b8" fontSize="11">
              {schematic.mcu.supplyRange}
            </text>

            {schematic.mcu.pins.map((pin, idx) => {
              const my = topPad + 48 + idx * rowHeight;
              return (
                <g key={`m-${pin}`}>
                  <circle cx="516" cy={my} r="5.5" fill="#22d3ee" />
                  <rect
                    x="528"
                    y={my - 13}
                    width="156"
                    height="26"
                    rx="6"
                    fill="rgba(30, 41, 59, 0.95)"
                    stroke="rgba(148, 163, 184, 0.35)"
                  />
                  <text
                    x="538"
                    y={my + 4}
                    fill="#f8fafc"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {pin}
                  </text>
                </g>
              );
            })}

            {/* Animated Neon SVG Wires + Flowing Electron Pulse Dots + Numbered Pin Bubbles */}
            {schematic.wires.map((wire) => {
              const sIdx = Math.max(0, schematic.peripheral.pins.indexOf(wire.sourceLabel));
              const tIdx = Math.max(0, schematic.mcu.pins.indexOf(wire.targetLabel));
              const y1 = topPad + 48 + sIdx * rowHeight;
              const y2 = topPad + 48 + tIdx * rowHeight;
              const pathD = `M 244 ${y1} C 350 ${y1}, 410 ${y2}, 516 ${y2}`;
              const midY = (y1 + y2) / 2;

              return (
                <g key={wire.id}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={wire.color}
                    strokeWidth="3"
                    strokeOpacity="0.85"
                    filter="url(#neonGlow)"
                  />
                  <circle r="4" fill="#ffffff">
                    <animateMotion
                      dur={`${1.8 + wire.index * 0.25}s`}
                      repeatCount="indefinite"
                      path={pathD}
                    />
                  </circle>
                  <circle
                    cx="380"
                    cy={midY}
                    r="11"
                    fill="#0f172a"
                    stroke={wire.color}
                    strokeWidth="2"
                  />
                  <text
                    x="380"
                    y={midY + 4}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="11"
                    fontWeight="700"
                  >
                    {wire.index}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Wire Legend */}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {schematic.wires.map((w) => (
            <div
              key={w.id}
              className="flex items-start gap-2.5 rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-xs"
            >
              <span
                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                style={{ backgroundColor: w.color }}
              >
                {w.index}
              </span>
              <div>
                <div className="font-mono font-semibold text-slate-100">
                  {w.sourceLabel} → {w.targetLabel}
                </div>
                <div className="text-slate-400">{w.note}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Voltage & Hardware Safety Callouts */}
      <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3.5 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          Operating Voltage & Pin Safety Callouts
        </div>
        <ul className="list-disc pl-5 text-xs text-amber-100/90 space-y-1">
          {schematic.safetyNotes.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      </div>

      {/* Ready-to-Flash Firmware Code */}
      <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-300">
            <Zap className="h-3.5 w-3.5" />
            <span>{schematic.id}.ino · C++ Firmware</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={onCopyCode}
              className="h-7 text-xs border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
              {copiedCode ? "Copied" : "Copy Code"}
            </Button>
            <Button
              size="sm"
              onClick={onDownloadIno}
              className="h-7 text-xs bg-cyan-600 hover:bg-cyan-500 text-white"
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Download .ino
            </Button>
          </div>
        </div>
        <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
          <code>{schematic.firmwareCode}</code>
        </pre>
      </div>
    </div>
  );
}

// ─── 3. Interactive 3D HoloGlobe & Geospatial Radar Canvas ───────────────────

export function InteractiveHoloGlobe({
  route,
  onChangeOrigin,
  onChangeDestination,
}: {
  route: FlightRouteMetrics;
  onChangeOrigin: (code: string) => void;
  onChangeDestination: (code: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animFrame = 0;
    // Center initial globe yaw near midpoint between origin and destination
    let yaw = -((route.origin.lon + route.destination.lon) / 2) * (Math.PI / 180);
    const pitch = 0.28;
    let pulseT = 0;

    const project3D = (
      latDeg: number,
      lonDeg: number,
      radius: number,
      cx: number,
      cy: number
    ) => {
      const lat = (latDeg * Math.PI) / 180;
      const lon = (lonDeg * Math.PI) / 180 + yaw;

      const x0 = Math.cos(lat) * Math.sin(lon);
      const y0 = Math.sin(lat);
      const z0 = Math.cos(lat) * Math.cos(lon);

      // Pitch tilt around X-axis
      const y1 = y0 * Math.cos(pitch) - z0 * Math.sin(pitch);
      const z1 = y0 * Math.sin(pitch) + z0 * Math.cos(pitch);

      return {
        x: cx + x0 * radius,
        y: cy - y1 * radius,
        z: z1,
      };
    };

    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.min(w, h) * 0.39;

      ctx.clearRect(0, 0, w, h);

      // Atmospheric outer halo
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.75, cx, cy, radius * 1.22);
      halo.addColorStop(0, "rgba(6, 182, 212, 0.18)");
      halo.addColorStop(1, "rgba(2, 6, 23, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.22, 0, Math.PI * 2);
      ctx.fill();

      // Core 3D sphere body
      const sphereGrad = ctx.createRadialGradient(
        cx - radius * 0.3,
        cy - radius * 0.3,
        radius * 0.1,
        cx,
        cy,
        radius
      );
      sphereGrad.addColorStop(0, "#0f2942");
      sphereGrad.addColorStop(0.7, "#071426");
      sphereGrad.addColorStop(1, "#020617");
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(34, 211, 238, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Latitude graticules
      ctx.lineWidth = 0.8;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let started = false;
        for (let lon = -180; lon <= 180; lon += 6) {
          const p = project3D(lat, lon, radius, cx, cy);
          if (p.z > 0) {
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            started = false;
          }
        }
        ctx.strokeStyle = lat === 0 ? "rgba(56, 189, 248, 0.32)" : "rgba(56, 189, 248, 0.14)";
        ctx.stroke();
      }

      // Longitude meridians
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath();
        let started = false;
        for (let lat = -85; lat <= 85; lat += 5) {
          const p = project3D(lat, lon, radius, cx, cy);
          if (p.z > 0) {
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            started = false;
          }
        }
        ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
        ctx.stroke();
      }

      // Plot global hub beacons
      for (const hub of GLOBAL_GEO_HUBS) {
        const p = project3D(hub.lat, hub.lon, radius, cx, cy);
        if (p.z <= 0) continue;
        const isEndpoint =
          hub.code === route.origin.code || hub.code === route.destination.code;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isEndpoint ? 4.5 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = isEndpoint ? "#fbbf24" : "#38bdf8";
        ctx.fill();

        ctx.font = isEndpoint ? "bold 11px monospace" : "10px monospace";
        ctx.fillStyle = isEndpoint ? "#fde68a" : "rgba(186, 230, 253, 0.75)";
        ctx.fillText(hub.code, p.x + 7, p.y + 3);
      }

      // Great-circle elevated flight arc
      ctx.beginPath();
      let arcStarted = false;
      for (const wp of route.waypoints) {
        const lift = 1 + Math.sin(wp.t * Math.PI) * 0.12;
        const p = project3D(wp.lat, wp.lon, radius * lift, cx, cy);
        if (p.z > -0.15) {
          if (!arcStarted) {
            ctx.moveTo(p.x, p.y);
            arcStarted = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else {
          arcStarted = false;
        }
      }
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 2.6;
      ctx.shadowColor = "rgba(34, 211, 238, 0.8)";
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Live aircraft telemetry pulse along geodesic
      const wpIdx = Math.min(
        route.waypoints.length - 1,
        Math.floor(pulseT * route.waypoints.length)
      );
      const activeWp = route.waypoints[wpIdx];
      if (activeWp) {
        const lift = 1 + Math.sin(activeWp.t * Math.PI) * 0.12;
        const planePos = project3D(activeWp.lat, activeWp.lon, radius * lift, cx, cy);
        if (planePos.z > -0.1) {
          ctx.beginPath();
          ctx.arc(planePos.x, planePos.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(planePos.x, planePos.y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      yaw += 0.0022;
      pulseT = (pulseT + 0.006) % 1;
      animFrame = window.requestAnimationFrame(render);
    };

    render();
    return () => window.cancelAnimationFrame(animFrame);
  }, [route]);

  return (
    <div className="space-y-4">
      {/* Origin / Destination Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-cyan-500/25 bg-slate-950/70 p-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
            Origin Hub
          </label>
          <select
            value={route.origin.code}
            onChange={(e) => onChangeOrigin(e.target.value)}
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100"
          >
            {GLOBAL_GEO_HUBS.map((h) => (
              <option key={h.code} value={h.code}>
                {h.city}, {h.country} ({h.code})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-slate-950/70 p-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-amber-300 mb-1.5">
            Destination Hub
          </label>
          <select
            value={route.destination.code}
            onChange={(e) => onChangeDestination(e.target.value)}
            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100"
          >
            {GLOBAL_GEO_HUBS.map((h) => (
              <option key={h.code} value={h.code}>
                {h.city}, {h.country} ({h.code})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3D Canvas + Telemetry Readout */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-center rounded-2xl border border-cyan-500/30 bg-slate-950 p-4">
        <div className="lg:col-span-3 flex justify-center">
          <canvas
            ref={canvasRef}
            width={460}
            height={340}
            className="max-w-full h-auto rounded-xl"
          />
        </div>

        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center gap-2 text-cyan-300 text-xs font-mono uppercase tracking-wider">
            <Globe2 className="h-4 w-4" />
            Geodesic Flight Radar
          </div>
          <div className="text-lg font-bold text-white flex items-center gap-2">
            <span>{route.origin.city}</span>
            <Plane className="h-4 w-4 text-amber-400" />
            <span>{route.destination.city}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
              <div className="text-slate-400">Great-Circle Distance</div>
              <div className="text-sm font-mono font-bold text-cyan-300">
                {route.distanceKm.toLocaleString()} km
              </div>
              <div className="text-[11px] text-slate-500">
                {route.distanceNm.toLocaleString()} NM
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
              <div className="text-slate-400">Est. Jet Block Time</div>
              <div className="text-sm font-mono font-bold text-amber-300">
                ~{route.estimatedFlightHours} hrs
              </div>
              <div className="text-[11px] text-slate-500">
                Bearing {route.bearingDeg}°
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" />
              Destination Critical POIs ({route.destination.city})
            </div>
            <div className="space-y-1.5">
              {route.destination.pois.map((poi, idx) => (
                <div key={idx} className="text-xs border-l-2 border-cyan-500/50 pl-2">
                  <div className="font-medium text-slate-100">
                    {poi.name}{" "}
                    <span className="text-[10px] text-cyan-300 font-mono">
                      [{poi.category}]
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{poi.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
