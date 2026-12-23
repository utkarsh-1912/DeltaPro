"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Loader2, MailCheck } from "lucide-react";
import { AuthPanel } from "@/components/auth-panel";
import { FieldLabel } from "@/components/page";
import { CountryField, CurrencyField, LocaleField, TimezoneField } from "@/components/people-settings/region-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/use-api";
import { countryInfo } from "@/lib/region";

export default function SignupPage() {
  const [f, setF] = React.useState({ name: "", email: "", company: "", country: "", currency: "", timezone: "", locale: "" });
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const set = (key: keyof typeof f) => (value: string) => setF(p => ({ ...p, [key]: value }));
  const pick = (country: string) => {
    const c = countryInfo(country);
    if (c) setF(p => ({ ...p, country, currency: c.currency, timezone: c.timezone, locale: c.locale }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const { name, email, company, ...region } = f;
    try {
      await api("/api/auth/register", { method: "POST", json: { name, email, company, region } });
      setSentTo(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The link wasn’t sent. Try again.");
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="flex min-h-screen w-full">
      <AuthPanel title="Run people operations in every country you work in." body="Set up your company now. You can add locations, single sign-on and your other tools later." />
      <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden className="h-3.5 w-3.5" /> Home</Link>
          {sentTo ? (
            <div role="status">
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"><MailCheck className="h-5 w-5" /></span>
              <h1 className="page-title mt-5">Check your email</h1>
              <p className="mt-1.5 text-muted-foreground">We sent a link to <span className="break-all font-medium text-foreground">{sentTo}</span>. Open it to confirm the address and choose a password. It works for 24 hours.</p>
              <Button variant="outline" className="mt-5" onClick={() => setSentTo(null)}>Change my details</Button>
            </div>
          ) : (
            <>
              <h1 className="page-title">Create your company</h1>
              <p className="mt-1.5 text-muted-foreground">We’ll email you a link to confirm your address.</p>
              <form onSubmit={submit} className="mt-6 space-y-4">
                <div className="space-y-1.5"><FieldLabel htmlFor="su-name">Your name</FieldLabel><Input id="su-name" autoComplete="name" required maxLength={100} value={f.name} onChange={e => set("name")(e.target.value)} /></div>
                <div className="space-y-1.5"><FieldLabel htmlFor="su-email">Work email</FieldLabel><Input id="su-email" type="email" autoComplete="email" required maxLength={254} value={f.email} onChange={e => set("email")(e.target.value)} /></div>
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="su-company">Company name</FieldLabel>
                  <Input id="su-company" autoComplete="organization" required minLength={2} maxLength={100} value={f.company} onChange={e => set("company")(e.target.value)} />
                  <p className="text-[12px] text-muted-foreground">If your company already uses DeltaPro and lets your email domain join, you’ll join it instead.</p>
                </div>
                <CountryField id="su-country" label="Headquarters country" value={f.country} onChange={pick} />
                {f.country && (
                  <details className="group rounded-lg border">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[13px] [&::-webkit-details-marker]:hidden">
                      <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-open:rotate-90" />
                      <span className="min-w-0">Currency, time zone and formats<span className="block truncate text-[12px] text-muted-foreground">{f.currency} · {f.timezone.replace(/_/g, " ")}</span></span>
                    </summary>
                    <div className="space-y-4 border-t px-3 py-3">
                      <CurrencyField id="su-currency" value={f.currency} onChange={set("currency")} />
                      <TimezoneField id="su-timezone" value={f.timezone} onChange={set("timezone")} />
                      <LocaleField id="su-locale" country={f.country} value={f.locale} onChange={set("locale")} />
                      <p className="text-[12px] text-muted-foreground">You can change these later in Organization.</p>
                    </div>
                  </details>
                )}
                {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
                <Button type="submit" className="w-full" disabled={sending}>{sending && <Loader2 className="animate-spin" />} Email me a link</Button>
              </form>
            </>
          )}
          <p className="mt-6 text-[13px] text-muted-foreground">Already have an account? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
