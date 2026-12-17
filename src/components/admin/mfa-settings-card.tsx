"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Loader2, ShieldCheck, ShieldAlert, Copy, RefreshCw, KeyRound, LogOut } from "lucide-react";
import { toast } from "sonner";
import qrcodeFactory from "@/lib/mfa/qrcode";

type MfaStatus = {
  email: string;
  role: string;
  mfaEnabled: boolean;
  mfaEnrolledAt: string | null;
  pendingEnrollment: boolean;
  recoveryCodesRemaining: number;
  policy: { mode: "warn" | "required"; deadline: string | null; required: boolean };
};

type ApiEnvelope<T> = { success: boolean; message?: string; error?: string; data?: T; errors?: string[] };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const json = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!res.ok || !json?.success) {
    throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
  }
  return json.data as T;
}

function QrCode({ value }: { value: string }) {
  const svg = useMemo(() => {
    try {
      const qr = qrcodeFactory(0, "M");
      qr.addData(value);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch {
      return "";
    }
  }, [value]);

  if (!svg) {
    return <div className="text-sm text-muted-foreground">QR code unavailable. Use the manual setup key below.</div>;
  }
  return (
    <div
      className="inline-block rounded-md border bg-white p-3 [&_svg]:h-44 [&_svg]:w-44"
      aria-label="MFA QR code"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function MfaSettingsCard() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  // enrollment
  const [setupPassword, setSetupPassword] = useState("");
  const [setupData, setSetupData] = useState<{ otpauthUri: string; secret: string; account: string } | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryAcknowledged, setRecoveryAcknowledged] = useState(false);

  // sensitive actions
  const [actionPassword, setActionPassword] = useState("");
  const [actionCode, setActionCode] = useState("");

  async function refresh() {
    setLoading(true);
    try {
      const data = await api<MfaStatus>("/api/v1/auth/mfa/status");
      setStatus(data);
      setForbidden(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load MFA status.";
      if (msg.toLowerCase().includes("forbidden") || msg.toLowerCase().includes("only super_admin")) {
        setForbidden(true);
      } else {
        // Non-super-admins won't see this card; keep silent on other pages.
        setForbidden(true);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied.`);
    } catch {
      toast.error("Copy failed.");
    }
  }

  async function startSetup() {
    setBusy("setup");
    try {
      const data = await api<{ otpauthUri: string; secret: string; account: string }>("/api/v1/auth/mfa/setup", {
        method: "POST",
        body: JSON.stringify({ password: setupPassword }),
      });
      setSetupData({ otpauthUri: data.otpauthUri, secret: data.secret, account: data.account });
      setRecoveryCodes(null);
      setRecoveryAcknowledged(false);
      setConfirmCode("");
      toast.success("MFA enrollment started. Scan the QR code and confirm.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to start MFA setup.");
    } finally {
      setBusy(null);
    }
  }

  async function confirmSetup() {
    setBusy("confirm");
    try {
      const data = await api<{ mfaEnabled: boolean; recoveryCodes: string[]; sessionRotated: boolean }>("/api/v1/auth/mfa/confirm", {
        method: "POST",
        body: JSON.stringify({ code: confirmCode }),
      });
      setRecoveryCodes(data.recoveryCodes || []);
      setRecoveryAcknowledged(false);
      setSetupData(null);
      setSetupPassword("");
      setConfirmCode("");
      toast.success("MFA enabled. Save your recovery codes now.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "MFA confirmation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function regenerateRecoveryCodes() {
    setBusy("regen");
    try {
      const data = await api<{ recoveryCodes: string[] }>("/api/v1/auth/mfa/recovery/regenerate", {
        method: "POST",
        body: JSON.stringify({ password: actionPassword, code: actionCode }),
      });
      setRecoveryCodes(data.recoveryCodes || []);
      setRecoveryAcknowledged(false);
      setActionPassword("");
      setActionCode("");
      toast.success("Recovery codes regenerated. Save them now.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Recovery code regeneration failed.");
    } finally {
      setBusy(null);
    }
  }

  async function disableMfa() {
    if (!window.confirm("Disable MFA for this privileged account? This reduces account security and will rotate sessions.")) return;
    setBusy("disable");
    try {
      await api("/api/v1/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify({ password: actionPassword, code: actionCode }),
      });
      setActionPassword("");
      setActionCode("");
      setSetupData(null);
      setRecoveryCodes(null);
      toast.success("MFA disabled. Sessions were rotated.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to disable MFA.");
    } finally {
      setBusy(null);
    }
  }

  async function revokeSessions() {
    if (!window.confirm("Revoke all sessions for this privileged account and keep only a new current session?")) return;
    setBusy("revoke");
    try {
      await api("/api/v1/auth/mfa/sessions/revoke", {
        method: "POST",
        body: JSON.stringify({ password: actionPassword, code: actionCode }),
      });
      setActionPassword("");
      setActionCode("");
      toast.success("All sessions revoked. Current session reissued.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to revoke sessions.");
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base">Super Admin MFA</CardTitle></CardHeader>
        <CardContent><div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading MFA status…</div></CardContent>
      </Card>
    );
  }
  if (forbidden || !status) return null;

  const showRecoveryCodes = recoveryCodes && recoveryCodes.length > 0 && !recoveryAcknowledged;

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              {status.mfaEnabled ? <ShieldCheck className="h-4 w-4 text-green-600" /> : <ShieldAlert className="h-4 w-4 text-amber-600" />}
              Privileged Account MFA
            </CardTitle>
            <CardDescription>
              Mandatory second factor for SUPER_ADMIN and OWNER accounts. Protects login even if a password is compromised.
            </CardDescription>
          </div>
          <Badge variant={status.mfaEnabled ? "default" : "destructive"}>
            {status.mfaEnabled ? "MFA enabled" : "MFA not enabled"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><div className="text-muted-foreground">Account</div><div className="font-medium break-all">{status.email}</div></div>
          <div><div className="text-muted-foreground">Enrolled</div><div className="font-medium">{status.mfaEnrolledAt ? new Date(status.mfaEnrolledAt).toLocaleString() : "Not enrolled"}</div></div>
          <div><div className="text-muted-foreground">Recovery codes remaining</div><div className="font-medium">{status.mfaEnabled ? status.recoveryCodesRemaining : "—"}</div></div>
          <div><div className="text-muted-foreground">Policy</div><div className="font-medium">{status.policy.required ? "Required" : `Warning (${status.policy.mode})`}{status.policy.deadline ? ` after ${new Date(status.policy.deadline).toLocaleString()}` : ""}</div></div>
        </div>

        {!status.mfaEnabled && (
          <Alert>
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>MFA enrollment required for privileged accounts</AlertTitle>
            <AlertDescription>
              This privileged account does not have MFA enabled. Enroll now. In production, password-only login is blocked unless enforcement is explicitly deferred.
            </AlertDescription>
          </Alert>
        )}

        {showRecoveryCodes && (
          <Alert className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
            <KeyRound className="h-4 w-4" />
            <AlertTitle>Recovery codes (shown once)</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>Save these codes in a secure password manager now. They will not be shown again. Each code can be used once.</p>
              <div className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-4">
                {recoveryCodes!.map((code) => (
                  <div key={code} className="rounded border bg-background px-2 py-1">{code}</div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => copy(recoveryCodes!.join("\n"), "Recovery codes")}>
                  <Copy className="mr-1 h-3.5 w-3.5" />Copy codes
                </Button>
                <Button type="button" size="sm" onClick={() => { setRecoveryAcknowledged(true); setRecoveryCodes(null); }}>
                  I saved these codes
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {!status.mfaEnabled && !setupData && (
          <div className="space-y-3 rounded-lg border p-4">
            <div className="font-medium">Enroll MFA</div>
            <p className="text-sm text-muted-foreground">Enter your password to start enrollment. You will scan a QR code with an authenticator app and confirm with a 6-digit code.</p>
            <div className="max-w-sm space-y-2">
              <Label htmlFor="mfa-setup-password">Current password</Label>
              <Input id="mfa-setup-password" type="password" value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <Button onClick={startSetup} disabled={busy === "setup" || !setupPassword}>
              {busy === "setup" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
              Start MFA enrollment
            </Button>
          </div>
        )}

        {setupData && (
          <div className="space-y-4 rounded-lg border p-4">
            <div className="font-medium">Confirm MFA enrollment</div>
            <p className="text-sm text-muted-foreground">Scan this QR code with Google Authenticator, 1Password, Authy, or another TOTP app. Then enter the 6-digit code to confirm. The secret is shown only during this enrollment.</p>
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
              <QrCode value={setupData.otpauthUri} />
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-muted-foreground">Account</div>
                  <div className="font-mono break-all">{setupData.account}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Manual setup key (Base32)</div>
                  <div className="flex items-center gap-2">
                    <code className="rounded border bg-muted px-2 py-1 break-all">{setupData.secret}</code>
                    <Button type="button" variant="outline" size="sm" onClick={() => copy(setupData.secret, "Setup key")}><Copy className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
                <div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => copy(setupData.otpauthUri, "otpauth URI")}>
                    <Copy className="mr-1 h-3.5 w-3.5" />Copy otpauth URI
                  </Button>
                </div>
              </div>
            </div>
            <div className="max-w-xs space-y-2">
              <Label htmlFor="mfa-confirm-code">Authenticator code</Label>
              <Input id="mfa-confirm-code" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={confirmCode} onChange={(e) => setConfirmCode(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={confirmSetup} disabled={busy === "confirm" || confirmCode.trim().length < 6}>
                {busy === "confirm" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Confirm and enable MFA
              </Button>
              <Button variant="outline" onClick={() => { setSetupData(null); setConfirmCode(""); }} disabled={busy === "confirm"}>Cancel</Button>
            </div>
          </div>
        )}

        {status.mfaEnabled && (
          <div className="space-y-4 rounded-lg border p-4">
            <div className="font-medium">MFA security actions</div>
            <p className="text-sm text-muted-foreground">Sensitive actions require your current password and a current authenticator code. Recovery codes are only shown when newly generated.</p>
            <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
              <div className="space-y-2">
                <Label htmlFor="mfa-action-password">Current password</Label>
                <Input id="mfa-action-password" type="password" value={actionPassword} onChange={(e) => setActionPassword(e.target.value)} autoComplete="current-password" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mfa-action-code">Authenticator / recovery code</Label>
                <Input id="mfa-action-code" value={actionCode} onChange={(e) => setActionCode(e.target.value)} autoComplete="one-time-code" placeholder="123456 or recovery code" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={regenerateRecoveryCodes} disabled={busy === "regen" || !actionPassword || !actionCode}>
                {busy === "regen" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Regenerate recovery codes
              </Button>
              <Button variant="outline" onClick={revokeSessions} disabled={busy === "revoke" || !actionPassword || !actionCode}>
                {busy === "revoke" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-4 w-4" />}
                Revoke all sessions
              </Button>
              <Button variant="destructive" onClick={disableMfa} disabled={busy === "disable" || !actionPassword || !actionCode}>
                {busy === "disable" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldAlert className="mr-2 h-4 w-4" />}
                Disable MFA
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Disabling MFA requires password + current MFA code, revokes existing sessions, and rotates the current session. Do not disable MFA unless you have an approved recovery reason.</p>
          </div>
        )}

        <div className="space-y-2 rounded-lg border p-4 text-sm">
          <div className="font-medium">Recovery procedure (if authenticators are lost)</div>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Use a saved one-time recovery code on the admin login MFA screen.</li>
            <li>If recovery codes are unavailable, a separate active SUPER_ADMIN must restore access through an approved administrative process.</li>
            <li>If all SUPER_ADMIN authenticators and recovery codes are lost, use the documented break-glass host procedure: verify identity out-of-band, connect to the production host with authorized SSH/DB access, clear only the affected user&apos;s MFA fields (<code>mfaEnabled=false</code>, clear MFA secret/recovery hashes/pending secret/counters), rotate sessions, and require immediate MFA re-enrollment. Do not expose MFA secrets in logs or tickets.</li>
            <li>After recovery, enroll MFA again immediately and regenerate recovery codes.</li>
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}
