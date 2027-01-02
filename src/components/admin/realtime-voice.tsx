"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";

type Status = {
  configured: boolean;
  enabled: boolean;
  used: { mine: number; total: number };
  limits: { perUser: number; total: number; seconds: number };
};
const URL_ = "/api/v1/admin/voice-realtime";

export function RealtimeVoice() {
  const [status, setStatus] = useState<Status | null>(null);
  const [live, setLive] = useState<"off" | "connecting" | "on">("off");
  const [muted, setMuted] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState("");
  const call = useRef<{ pc: RTCPeerConnection; mic: MediaStream; timer: number } | null>(null);
  const attempt = useRef(0);
  const conversationId = useRef<string | null>(null);

  const load = useCallback(() => {
    adminFetch<Status>(URL_).then((r) => setStatus(r.data ?? null)).catch(() => setStatus(null));
  }, []);

  const stop = useCallback(() => {
    attempt.current++;
    const c = call.current;
    call.current = null;
    if (c) {
      window.clearTimeout(c.timer);
      c.mic.getTracks().forEach((t) => t.stop());
      c.pc.close();
    }
    setLive("off");
    setMuted(false);
  }, []);

  useEffect(() => {
    load();
    return stop;
  }, [load, stop]);

  async function start() {
    stop();
    const id = attempt.current;
    setError("");
    setLive("connecting");
    let mic: MediaStream | undefined;
    let pc: RTCPeerConnection | undefined;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      pc = new RTCPeerConnection();
      const speaker = new Audio();
      speaker.autoplay = true;
      pc.ontrack = (e) => (speaker.srcObject = e.streams[0]);
      pc.addTrack(mic.getTracks()[0], mic);
      const channel = pc.createDataChannel("oai-events");
      const send = (event: object) => channel.readyState === "open" && channel.send(JSON.stringify(event));
      channel.onmessage = async (message) => {
        const e = JSON.parse(message.data);
        const say = (line: string) => setLines((l) => [...l.slice(-19), line]);
        if (e.type === "conversation.item.input_audio_transcription.completed") say(`You: ${e.transcript}`);
        if (e.type === "response.output_audio_transcript.done") say(`ALAMINN: ${e.transcript}`);
        if (e.type === "response.output_item.done" && e.item?.type === "function_call") {
          let output = "The agent is unavailable.";
          try {
            const { question } = JSON.parse(e.item.arguments);
            const r = await adminFetch<{ answer: string; conversationId: string }>(URL_, {
              method: "POST",
              body: JSON.stringify({
                action: "ask",
                question,
                ...(conversationId.current ? { conversationId: conversationId.current } : {}),
              }),
            });
            if (r.data?.conversationId) conversationId.current = r.data.conversationId;
            output = r.data?.answer || output;
          } catch {
            // The fixed message above is spoken instead.
          }
          send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: e.item.call_id, output } });
          send({ type: "response.create" });
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc?.connectionState === "failed") {
          setError("Voice connection lost. You can keep using text chat.");
          stop();
        }
      };
      await pc.setLocalDescription(await pc.createOffer());
      const res = await fetch(URL_, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "session",
          sdp: pc.localDescription!.sdp,
          ...(conversationId.current ? { conversationId: conversationId.current } : {}),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Voice is unavailable.");
      const responseConversationId = res.headers.get("X-Alamin-Conversation-Id");
      if (responseConversationId) conversationId.current = responseConversationId;
      await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
      if (id !== attempt.current) throw new Error("cancelled");
      const seconds = status?.limits.seconds ?? 300;
      call.current = { pc, mic, timer: window.setTimeout(stop, seconds * 1000) };
      setLive("on");
    } catch (err) {
      mic?.getTracks().forEach((t) => t.stop());
      pc?.close();
      if (id === attempt.current) {
        setError(`${err instanceof Error ? err.message : "Voice is unavailable."} You can keep using text chat.`);
        setLive("off");
      }
    }
    load();
  }

  async function toggle() {
    stop();
    try {
      await adminFetch(URL_, { method: "POST", body: JSON.stringify({ action: "switch", enabled: !status?.enabled }) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the setting.");
    }
    load();
  }

  if (!status) return null;
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Live voice (OpenAI Realtime, paid)</h2>
      <p className="text-xs text-muted-foreground">
        Your audio is sent to OpenAI. Sessions in the last 24 hours: you {status.used.mine}/{status.limits.perUser},
        everyone {status.used.total}/{status.limits.total}. {status.configured ? "" : "OPENAI_API_KEY is not set."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!status.enabled || !status.configured} onClick={() => (live === "off" ? void start() : stop())}>
          {live === "off" ? "Start talking" : live === "connecting" ? "Cancel" : "Stop"}
        </Button>
        {live === "on" && (
          <Button type="button" variant="outline" aria-pressed={muted} onClick={() => {
            call.current?.mic.getAudioTracks().forEach((t) => (t.enabled = muted));
            setMuted(!muted);
          }}>{muted ? "Unmute" : "Mute"}</Button>
        )}
        <Button type="button" variant="outline" onClick={() => void toggle()}>
          {status.enabled ? "Turn off for everyone" : "Turn on"}
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div aria-live="polite" className="max-h-48 space-y-1 overflow-y-auto text-sm">
        {lines.map((line, i) => <p key={i}>{line}</p>)}
      </div>
    </section>
  );
}
