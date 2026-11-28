"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Envelope<T> = { success: boolean; message?: string; data?: T };
function safeNext(value: string | null) { return value && value.startsWith("/") && !value.startsWith("//") && !/[\\\x00-\x20]/.test(value) ? value : "/community"; }

export default function CommunitySignInPage() {
  const router = useRouter();
  const search = useSearchParams();
  const next = safeNext(search.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email.trim().toLowerCase(), password }) });
      const envelope = await response.json() as Envelope<unknown>;
      if (!response.ok || !envelope.success) throw new Error(envelope.message || "Sign in failed.");
      router.replace(next); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed."); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4"><div className="w-full max-w-md rounded-2xl border bg-white p-7 shadow-sm"><Link href="/community" className="text-sm text-orange-700">← Community</Link><h1 className="mt-4 text-2xl font-bold">Sign in to ALAMINN</h1><p className="mt-1 text-sm text-muted-foreground">Use your existing ALAMINN account to join groups and comment.</p><form className="mt-6 space-y-4" onSubmit={submit}><label className="block space-y-1 text-sm"><span>Email</span><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label><label className="block space-y-1 text-sm"><span>Password</span><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<Button className="w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button></form><p className="mt-5 border-t pt-4 text-xs leading-5 text-muted-foreground">Community accounts are provisioned by an ALAMINN administrator. Ask an administrator to create a user with the Community Member role if you do not have an account. Password reset is available from the <Link href="/admin/login" className="underline">account sign-in page</Link>.</p></div></main>;
}
