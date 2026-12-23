"use client";

import * as React from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel } from "@/components/page";
import { eventLabel } from "./shared";
import type { Connection, Field } from "./types";

type FormValues = { config: Record<string, any>; credentials: Record<string, any>; events: string[] };

export function startValues(fields: Field[], events: string[], connection?: Connection): FormValues {
  return {
    config: Object.fromEntries(fields.filter(f => f.scope === "config").map(f => [f.key, connection?.config[f.key] ?? f.default ?? (f.type === "boolean" ? false : "")])),
    credentials: {},
    events: connection?.events ?? events,
  };
}

/** A plugin's own settings, then which events it gets. */
export function SettingsForm({ fields, eventTypes, values, onChange, connection, signIn }: {
  fields: Field[]; eventTypes: string[]; values: FormValues; onChange: (v: FormValues) => void; connection?: Connection; signIn?: boolean;
}) {
  const id = React.useId();
  const set = (f: Field, value: unknown) => onChange({ ...values, [f.scope]: { ...values[f.scope], [f.key]: value } });
  const everything = values.events.includes("*");
  const toggle = (type: string, on: boolean) => {
    const now = everything ? eventTypes : values.events;
    onChange({ ...values, events: on ? [...now, type] : now.filter(e => e !== type) });
  };
  return (
    <div className="space-y-4">
      {fields.map(f => {
        const input = `${id}-${f.key}`, help = f.help ? `${input}-help` : undefined;
        const saved = f.scope === "credentials" ? connection?.credentialsSet[f.key] : undefined;
        const cleared = f.scope === "credentials" && values.credentials[f.key] === null;
        const value = values[f.scope][f.key];
        // With the provider's own sign-in, its secrets are filled in by Connect.
        const required = f.required && !saved && !(signIn && f.scope === "credentials");
        if (f.type === "boolean") {
          return (
            <div key={f.key} className="flex items-start justify-between gap-4">
              <div><FieldLabel htmlFor={input}>{f.label}</FieldLabel>{f.help && <p id={help} className="mt-0.5 text-[12px] text-muted-foreground">{f.help}</p>}</div>
              <Switch id={input} checked={value === true || value === "true"} onCheckedChange={v => set(f, v)} aria-describedby={help} />
            </div>
          );
        }
        return (
          <div key={f.key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={input}>{f.label}{!f.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</FieldLabel>
              {saved && !f.required && <button type="button" className="text-[12px] text-muted-foreground underline-offset-2 hover:underline" onClick={() => set(f, cleared ? "" : null)}>{cleared ? "Keep it" : "Delete saved value"}</button>}
            </div>
            {f.type === "select" ? (
              <Select value={String(value ?? "")} onValueChange={v => set(f, v)}>
                <SelectTrigger id={input} aria-describedby={help}><SelectValue placeholder="Choose one" /></SelectTrigger>
                <SelectContent>{(f.options ?? []).map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            ) : f.type === "textarea" ? (
              <Textarea id={input} rows={4} required={required} placeholder={f.placeholder} aria-describedby={help} value={value ?? ""} onChange={e => set(f, e.target.value)} />
            ) : (
              <Input
                id={input}
                type={f.type === "secret" ? "password" : f.type === "url" ? "url" : f.type === "number" ? "number" : "text"}
                autoComplete={f.type === "secret" ? "new-password" : "off"}
                required={required}
                disabled={cleared}
                placeholder={cleared ? "Will be deleted when you save" : saved ? "Saved. Type to replace it." : f.placeholder}
                aria-describedby={help}
                value={value ?? ""}
                onChange={e => set(f, e.target.value)}
              />
            )}
            {f.help && <p id={help} className="text-[12px] text-muted-foreground">{f.help}</p>}
          </div>
        );
      })}
      {eventTypes.length > 0 && (
        <fieldset>
          <legend className="text-[12.5px] font-medium">What it gets told about</legend>
          <div className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {eventTypes.map(t => (
              <label key={t} className="flex items-center gap-2 text-[13px]">
                <Checkbox checked={everything || values.events.includes(t)} onCheckedChange={v => toggle(t, v === true)} />
                {eventLabel(t)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
