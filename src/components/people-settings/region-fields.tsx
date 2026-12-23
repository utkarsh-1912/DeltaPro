"use client";

import * as React from "react";
import { FieldLabel } from "@/components/page";
import { useRegion } from "@/components/region";
import { COUNTRIES, countryName, dayNames, formatDay, formatNumber } from "@/lib/region";
import { cn } from "@/lib/utils";
import { NativeSelect } from "./parts";

type Option = { value: string; label: string };
type FieldProps = { id: string; value: string; onChange: (v: string) => void; disabled?: boolean };

const built = new Map<string, Option[]>();

/**
 * Browsers and the server can name countries and time zones differently, so lists are built in the
 * browser only, once per `key`. Until then the current value stands in.
 */
function useOptions(key: string, make: () => Option[], value: string): Option[] {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => setReady(true), []);
  if (ready && !built.has(key)) built.set(key, make());
  const options = (ready && built.get(key)) || [];
  return !value || options.some(o => o.value === value) ? options : [{ value, label: value }, ...options];
}

const nameOf = (type: "currency" | "language", code: string, locale: string) => {
  try { return new Intl.DisplayNames([locale], { type }).of(code) ?? code; } catch { return code; }
};
const byLabel = (locale: string) => (a: Option, b: Option) => a.label.localeCompare(b.label, locale);

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return <div className="min-w-0 space-y-1.5"><FieldLabel htmlFor={id}>{label}</FieldLabel>{children}{hint && <p className="text-[12px] text-muted-foreground">{hint}</p>}</div>;
}

const Options = ({ options }: { options: Option[] }) => <>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</>;

/** `everyone` adds a first choice, with an empty value, for rules that cover every country. */
export function CountryField({ label = "Country", hint, everyone, ...p }: FieldProps & { label?: string; hint?: string; everyone?: string }) {
  const { region } = useRegion();
  const options = useOptions(`country:${region.locale}`, () => COUNTRIES.map(c => ({ value: c.code, label: countryName(c.code, region.locale) })).sort(byLabel(region.locale)), p.value);
  return (
    <Field id={p.id} label={label} hint={hint}>
      <NativeSelect id={p.id} required={!everyone} disabled={p.disabled} value={p.value} onChange={e => p.onChange(e.target.value)}>
        {everyone ? <option value="">{everyone}</option> : <option value="" disabled>Choose a country</option>}
        <Options options={options} />
      </NativeSelect>
    </Field>
  );
}

export function CurrencyField({ label = "Currency", hint, ...p }: FieldProps & { label?: string; hint?: string }) {
  const { region } = useRegion();
  const options = useOptions(`currency:${region.locale}`, () => [...new Set(COUNTRIES.map(c => c.currency))].map(c => ({ value: c, label: `${c} · ${nameOf("currency", c, region.locale)}` })).sort(byLabel(region.locale)), p.value);
  return <Field id={p.id} label={label} hint={hint}><NativeSelect id={p.id} required disabled={p.disabled} value={p.value} onChange={e => p.onChange(e.target.value)}><Options options={options} /></NativeSelect></Field>;
}

export function TimezoneField({ hint, ...p }: FieldProps & { hint?: string }) {
  const options = useOptions("timezone", () => ["UTC", ...Intl.supportedValuesOf("timeZone").filter(z => z !== "UTC")].map(z => ({ value: z, label: z.replace(/_/g, " ") })), p.value);
  return <Field id={p.id} label="Time zone" hint={hint}><NativeSelect id={p.id} required disabled={p.disabled} value={p.value} onChange={e => p.onChange(e.target.value)}><Options options={options} /></NativeSelect></Field>;
}

/** How dates and numbers are written. Offers each country's own format, and English for the chosen country. */
export function LocaleField({ country, ...p }: FieldProps & { country: string }) {
  const { region } = useRegion();
  const options = useOptions(
    `locale:${region.locale}:${country}`,
    () => [...new Set([...(country ? [`en-${country}`] : []), ...COUNTRIES.map(c => c.locale)])].map(l => ({ value: l, label: nameOf("language", l, region.locale) })).sort(byLabel(region.locale)),
    p.value,
  );
  return (
    <Field id={p.id} label="Date and number format" hint={p.value ? `Looks like ${formatDay("2027-01-31", { locale: p.value })} and ${formatNumber(1234567.5, { locale: p.value })}` : undefined}>
      <NativeSelect id={p.id} required disabled={p.disabled} value={p.value} onChange={e => p.onChange(e.target.value)}><Options options={options} /></NativeSelect>
    </Field>
  );
}

/** Weekday numbers in the order this organization's week runs. */
export const weekOrder = (weekStart: number) => [0, 1, 2, 3, 4, 5, 6].map(i => (weekStart + i) % 7);

export function WeekStartField(p: Omit<FieldProps, "value" | "onChange"> & { value: number; onChange: (v: number) => void }) {
  const { weekdays } = useRegion();
  const names = weekdays("long");
  return <Field id={p.id} label="Week starts on"><NativeSelect id={p.id} disabled={p.disabled} value={p.value} onChange={e => p.onChange(Number(e.target.value))}>{weekOrder(1).map(d => <option key={d} value={d}>{names[d]}</option>)}</NativeSelect></Field>;
}

export function WorkDaysField({ value, onChange, disabled, weekStart }: { value: number[]; onChange: (v: number[]) => void; disabled?: boolean; weekStart?: number }) {
  const { region } = useRegion();
  const id = React.useId();
  const short = dayNames(region), long = dayNames(region, "long");
  return (
    <div className="space-y-1.5">
      <p id={id} className="text-[12.5px] font-medium">Working days</p>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        {weekOrder(weekStart ?? region.weekStart).map(d => {
          const on = value.includes(d);
          return (
            <button
              key={d} type="button" aria-pressed={on} aria-label={long[d]} disabled={disabled}
              onClick={() => onChange(on ? value.filter(x => x !== d) : [...value, d].sort())}
              className={cn("h-8 min-w-10 rounded-md border px-2 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50", on ? "border-primary bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted")}
            >
              {short[d]}
            </button>
          );
        })}
      </div>
      {value.length === 0 && <p role="alert" className="text-[12px] text-destructive">Choose at least one working day.</p>}
    </div>
  );
}
