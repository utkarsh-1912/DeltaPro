"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Logo } from "@/components/brand";
import { Globe } from "@/components/globe";
import { FieldLabel } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const Brand = () => <span className="flex items-center gap-2"><Logo className="h-7 w-7" /><span className="text-[16px] font-semibold tracking-tight">DeltaPro</span></span>;

/** Left half of the sign-in and sign-up screens on wide displays. */
export function AuthPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="relative hidden flex-1 flex-col justify-between overflow-hidden border-r bg-canvas p-10 lg:flex">
      <div aria-hidden className="aurora" />
      <div className="relative"><Brand /></div>
      <div className="relative mt-8 max-w-md">
        <h2 className="text-[30px] font-semibold leading-tight tracking-[-0.025em]">{title}</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <Globe className="mx-auto w-full max-w-[min(100%,58vh)]" />
      <p className="relative text-[12px] text-muted-foreground">Daylight right now. Bright cities are in working hours.</p>
    </div>
  );
}

/** One short task on its own page: a password, an email address. */
export function AuthCard({ title, children, back }: { title: string; children: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        {back && <Link href={back.href} className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden className="h-3.5 w-3.5" /> {back.label}</Link>}
        <div className="surface p-6">
          <Brand />
          <h1 className="page-title mt-6">{title}</h1>
          <div className="mt-1.5 text-[13.5px] text-muted-foreground">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** The token from an emailed link. It sits in the fragment so it never reaches a server log. Undefined until read. */
export function useLinkToken(): string | null | undefined {
  const [token, setToken] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => setToken(new URLSearchParams(window.location.hash.slice(1)).get("token")), []);
  return token;
}

/** Choose a password, twice. `email` lets password managers file it under the right account. */
export function NewPasswordForm({ email, action, onSubmit }: { email?: string; action: string; onSubmit: (password: string) => Promise<void> }) {
  const [password, setPassword] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== again) return setError("The passwords don’t match.");
    setSaving(true);
    setError(null);
    try {
      await onSubmit(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-5 space-y-4 text-foreground">
      {email && <input type="email" autoComplete="username" value={email} readOnly hidden />}
      <div className="space-y-1.5"><FieldLabel htmlFor="pw-new">Password</FieldLabel><Input id="pw-new" type="password" autoComplete="new-password" required maxLength={200} aria-describedby="pw-hint" value={password} onChange={e => setPassword(e.target.value)} /><p id="pw-hint" className="text-[12px] text-muted-foreground">At least 8 characters.</p></div>
      <div className="space-y-1.5"><FieldLabel htmlFor="pw-again">Password again</FieldLabel><Input id="pw-again" type="password" autoComplete="new-password" required maxLength={200} value={again} onChange={e => setAgain(e.target.value)} /></div>
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={saving}>{saving && <Loader2 className="animate-spin" />} {action}</Button>
    </form>
  );
}
