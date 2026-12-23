"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { AuthPanel } from "@/components/auth-panel";
import { FieldLabel } from "@/components/page";
import { SsoButtons } from "@/components/sso-buttons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const SSO_ERRORS: Record<string, string> = {
  EmailNotVerified: "Your provider hasn’t confirmed that you own this email address. Sign in with your password, or ask your administrator.",
  SignupClosed: "There’s no account for this email. Ask your administrator to add you.",
  AccessDenied: "This account can’t sign in here. Ask your administrator.",
};

/** Where to go after signing in. Only ever a page of this site. */
function nextPage() {
  const from = new URLSearchParams(window.location.search).get("from");
  if (!from) return "/dashboard";
  try {
    const url = new URL(from, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/dashboard";
  } catch {
    return "/dashboard";
  }
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [visible, setVisible] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (code) setError(SSO_ERRORS[code] ?? "Sign-in didn’t finish. Try again.");
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn("credentials", { redirect: false, email, password });
      if (!result?.error) return router.push(nextPage());
      setError(result.code === "rate_limited" ? "Too many attempts. Wait 15 minutes, or reset your password." : "That email and password don’t match an account.");
    } catch {
      setError("DeltaPro can’t be reached. Check your connection and try again.");
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen w-full">
      <AuthPanel title="Your team’s day, in one place." body="Clock in, plan time off, swap a shift, or see what is waiting for you." />
      <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden className="h-3.5 w-3.5" /> Home</Link>
          <h1 className="page-title">Sign in</h1>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="space-y-1.5"><FieldLabel htmlFor="li-email">Work email</FieldLabel><Input id="li-email" name="email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between"><FieldLabel htmlFor="li-password">Password</FieldLabel><Link href="/forgot-password" className="text-[12.5px] text-primary hover:underline">Forgot password?</Link></div>
              <div className="relative">
                <Input id="li-password" name="password" type={visible ? "text" : "password"} autoComplete="current-password" required className="pr-10" value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" onClick={() => setVisible(v => !v)} aria-label={visible ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground">{visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </div>
            </div>
            {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px]">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Sign in</Button>
          </form>
          <SsoButtons disabled={busy} />
          <p className="mt-6 text-[13px] text-muted-foreground">New to DeltaPro? <Link href="/signup" className="text-primary hover:underline">Create your company</Link></p>
        </div>
      </div>
    </div>
  );
}
