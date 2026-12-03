"use client";
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { adminFetch } from "@/components/admin/lib";
import { toast } from "sonner";
type State = { engagementEnabled: boolean; publishingEnabled: boolean; generationEnabled: boolean; version: number; changedByName: string | null; updatedAt: string };
/**
 * Global automation switch (spec §5). Server-enforced; this is only the control surface. Manual replies stay available when OFF.
 * `compact` shortens the labels so the control fits a narrow top bar; both switches stay available.
 */
export function AutomationSwitch({ compact = false }: { compact?: boolean } = {}) {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { adminFetch<State>("/api/v1/admin/social/automation").then((e) => setS(e.data)).catch(() => setS(null)); }, []);
  async function toggle(v: boolean) {
    setBusy(true);
    try { const e = await adminFetch<State>("/api/v1/admin/social/automation", { method: "PUT", body: JSON.stringify({ engagementEnabled: v }) }); setS(e.data); toast.success(v ? "Automation ON — eligible rules may auto-reply." : "Automation OFF — auto-replies blocked server-side. Manual replies still work."); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Only OWNER/SUPER_ADMIN can change this."); }
    finally { setBusy(false); }
  }
  async function togglePublishing(v: boolean) {
    setBusy(true);
    try { const e = await adminFetch<State>("/api/v1/admin/social/publishing", { method: "PUT", body: JSON.stringify({ enabled: v }) }); setS(e.data); toast.success(v ? "Scheduled publishing enabled." : "Scheduled publishing disabled."); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Publishing permission required."); }
    finally { setBusy(false); }
  }
  if (!s) return null;
  return (
    <div className="flex items-center gap-2 whitespace-nowrap" title={s.changedByName ? `Last changed by ${s.changedByName} · v${s.version}` : `v${s.version}`}>
      <span className={`text-xs font-semibold ${s.engagementEnabled ? "text-emerald-600" : "text-rose-600"}`}>{compact ? "Auto-reply" : "AI Auto-Reply"} {s.engagementEnabled ? "ON" : "OFF"}</span>
      <Switch checked={s.engagementEnabled} onCheckedChange={toggle} disabled={busy} aria-label="AI auto-reply switch" />
      <span className={compact ? "text-xs font-semibold border-l pl-2" : "hidden xl:inline text-xs font-semibold border-l pl-2"}>Publish {s.publishingEnabled ? "ON" : "OFF"}</span>
      <Switch className={compact ? "" : "hidden xl:inline-flex"} checked={s.publishingEnabled} onCheckedChange={togglePublishing} disabled={busy} aria-label="Scheduled publishing switch" />
    </div>
  );
}
