"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { AuthCard } from "@/components/auth-panel";
import { FieldLabel } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/use-api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await api("/api/auth/password-reset", { method: "POST", json: { email } });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The link wasn’t sent. Try again.");
    } finally {
      setSending(false);
    }
  };
  const back = { href: "/login", label: "Back to sign in" };
  if (sent) {
    return (
      <AuthCard title="Check your email" back={back}>
        <p role="status">If <span className="font-medium text-foreground">{email}</span> has an account, a link to choose a new password is on its way. It works for one hour.</p>
        <Button variant="outline" className="mt-5" onClick={() => setSent(false)}>Use a different email</Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Reset your password" back={back}>
      <p>We’ll email you a link to choose a new one.</p>
      <form onSubmit={submit} className="mt-5 space-y-4 text-foreground">
        <div className="space-y-1.5"><FieldLabel htmlFor="reset-email">Work email</FieldLabel><Input id="reset-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></div>
        {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={sending}>{sending && <Loader2 className="animate-spin" />} Send reset link</Button>
      </form>
    </AuthCard>
  );
}
