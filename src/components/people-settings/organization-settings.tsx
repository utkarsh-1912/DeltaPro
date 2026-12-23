"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Callout, FieldLabel, Panel } from "@/components/page";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { countryInfo, type Region } from "@/lib/region";
import { FormError, messageOf } from "./parts";
import { CountryField, CurrencyField, LocaleField, TimezoneField, WeekStartField, WorkDaysField } from "./region-fields";

export type Organization = Region & { id: string; name: string; slug: string; domain: string | null; allowDomainJoin: boolean; plan: string; attendanceLop: boolean };

function useSave(onSaved: () => void) {
  const { update } = useSession();
  const { toast } = useToast();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (patch: object, done: string, description?: string) => {
    setSaving(true);
    setError(null);
    try {
      await api("/api/organization", { method: "PATCH", json: patch });
      await update();
      toast({ title: done, description });
      onSaved();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}

function Footer({ saving, error, disabled, label }: { saving: boolean; error: string | null; disabled?: boolean; label: string }) {
  return <div className="space-y-3"><FormError>{error}</FormError><div className="flex justify-end"><Button type="submit" disabled={saving || disabled}>{saving && <Loader2 className="animate-spin" />} {label}</Button></div></div>;
}

function CompanyForm({ org, editable, onSaved }: { org: Organization; editable: boolean; onSaved: () => void }) {
  const [f, setF] = React.useState({ name: org.name, domain: org.domain ?? "", allowDomainJoin: org.allowDomainJoin });
  const { saving, error, save } = useSave(onSaved);
  return (
    <Panel title="Company" description="How people find and join you.">
      <form className="space-y-4 p-4" onSubmit={e => { e.preventDefault(); save({ name: f.name, domain: f.domain || null, allowDomainJoin: !!f.domain && f.allowDomainJoin }, "Company saved"); }}>
        <div className="space-y-1.5"><FieldLabel htmlFor="org-name">Name</FieldLabel><Input id="org-name" required minLength={2} maxLength={100} disabled={!editable} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
        <div className="space-y-1.5">
          <FieldLabel htmlFor="org-domain">Email domain</FieldLabel>
          <Input id="org-domain" autoComplete="off" disabled={!editable} placeholder="yourcompany.com" value={f.domain} onChange={e => setF({ ...f, domain: e.target.value })} />
          <p className="text-[12px] text-muted-foreground">You need a confirmed address at this domain to claim it.</p>
        </div>
        <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 text-[13px]">
          <span>Let anyone with an @{f.domain || "domain"} email join<span className="block text-[12px] text-muted-foreground">They join as employees when they sign up or use single sign-on.</span></span>
          <Switch disabled={!editable || !f.domain} checked={!!f.domain && f.allowDomainJoin} onCheckedChange={v => setF({ ...f, allowDomainJoin: v })} />
        </label>
        {editable && <Footer saving={saving} error={error} label="Save company" />}
      </form>
    </Panel>
  );
}

function RegionForm({ org, editable, onSaved }: { org: Organization; editable: boolean; onSaved: () => void }) {
  const [f, setF] = React.useState({ country: org.country, currency: org.currency, timezone: org.timezone, locale: org.locale, workDays: org.workDays, weekStart: org.weekStart, weeklyHours: String(org.weeklyHours) });
  const [suggested, setSuggested] = React.useState(false);
  const { saving, error, save } = useSave(onSaved);
  const pick = (country: string) => {
    const c = countryInfo(country);
    if (!c) return;
    setF(p => ({ ...p, country, currency: c.currency, timezone: c.timezone, locale: c.locale, workDays: c.workDays, weekStart: c.weekStart }));
    setSuggested(true);
  };
  const set = <K extends keyof typeof f>(key: K) => (value: (typeof f)[K]) => setF(p => ({ ...p, [key]: value }));
  return (
    <Panel title="Country and working week" description="Used for anyone without a location of their own.">
      <form className="space-y-4 p-4" onSubmit={e => { e.preventDefault(); setSuggested(false); save({ ...f, weeklyHours: Number(f.weeklyHours) }, "Region saved", "Changes can take up to 5 minutes to reach everyone."); }}>
        <CountryField id="org-country" label="Headquarters country" disabled={!editable} value={f.country} onChange={pick} />
        {suggested && <Callout tone="info">The usual currency, time zone, format and working week for this country are filled in below. Check them before you save.</Callout>}
        <div className="grid gap-4 sm:grid-cols-2">
          <CurrencyField id="org-currency" label="Reporting currency" disabled={!editable} value={f.currency} onChange={set("currency")} />
          <TimezoneField id="org-tz" disabled={!editable} value={f.timezone} onChange={set("timezone")} />
          <LocaleField id="org-locale" country={f.country} disabled={!editable} value={f.locale} onChange={set("locale")} />
          <WeekStartField id="org-weekstart" disabled={!editable} value={f.weekStart} onChange={set("weekStart")} />
        </div>
        <WorkDaysField disabled={!editable} weekStart={f.weekStart} value={f.workDays} onChange={set("workDays")} />
        <div className="space-y-1.5 sm:max-w-48"><FieldLabel htmlFor="org-hours">Hours in a full week</FieldLabel><Input id="org-hours" type="number" inputMode="decimal" required min={1} max={168} step={0.5} disabled={!editable} value={f.weeklyHours} onChange={e => set("weeklyHours")(e.target.value)} /></div>
        {editable && <p className="flex items-start gap-2 text-[12px] text-muted-foreground"><Clock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Changes can take up to 5 minutes to reach everyone who is signed in.</p>}
        {editable && <Footer saving={saving} error={error} disabled={!f.workDays.length} label="Save region" />}
      </form>
    </Panel>
  );
}

function AbsenceForm({ org, editable, onSaved }: { org: Organization; editable: boolean; onSaved: () => void }) {
  const [on, setOn] = React.useState(org.attendanceLop);
  const { saving, error, save } = useSave(onSaved);
  return (
    <Panel title="Absence and pay">
      <form className="space-y-4 p-4" onSubmit={e => { e.preventDefault(); save({ attendanceLop: on }, "Absence rule saved"); }}>
        <label className="flex items-center justify-between gap-4 text-[13px]">
          <span>Treat unexplained absence as unpaid<span className="block text-[12px] text-muted-foreground">Working days with no clock-in and no approved leave reduce pay. When this is off, only unpaid leave does.</span></span>
          <Switch disabled={!editable} checked={on} onCheckedChange={setOn} />
        </label>
        {editable && <Footer saving={saving} error={error} disabled={on === org.attendanceLop} label="Save absence rule" />}
      </form>
    </Panel>
  );
}

export function OrganizationSettings({ org, editable, onSaved }: { org: Organization; editable: boolean; onSaved: () => void }) {
  return (
    <div className="space-y-5">
      {!editable && <Callout>Only an admin can change these settings.</Callout>}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <RegionForm org={org} editable={editable} onSaved={onSaved} />
        <div className="space-y-5"><CompanyForm org={org} editable={editable} onSaved={onSaved} /><AbsenceForm org={org} editable={editable} onSaved={onSaved} /></div>
      </div>
    </div>
  );
}
