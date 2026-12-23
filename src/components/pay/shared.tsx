"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useRegion } from "@/components/region";
import { COUNTRIES } from "@/lib/region";

export type PayLine = { code: string; label: string; amount: number };
export type CurrencyTotal = { status: string; currency: string; amount: number; count: number };

/** "ACCESS_CARD" as "Access card". */
export const sentence = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");

export const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/** Today in the organization's timezone, as yyyy-MM-dd for date inputs. */
export function useToday() {
  const { region } = useRegion();
  return new Intl.DateTimeFormat("en-CA", { timeZone: region.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const digitsOf = (currency: string) => {
  try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; }
};
/** The `step` for an amount in this currency: whole numbers for JPY, cents for EUR. */
export const amountStep = (currency: string) => (digitsOf(currency) === 0 ? "1" : "0.01");

const CURRENCIES = Intl.supportedValuesOf("currency").filter(c => digitsOf(c) <= 2);

/** Type or pick a three-letter currency code. */
export function CurrencyInput({ id, value, onChange, required = true, disabled }: { id: string; value: string; onChange: (v: string) => void; required?: boolean; disabled?: boolean }) {
  const list = React.useId();
  return (
    <>
      <Input id={id} list={list} required={required} disabled={disabled} maxLength={3} pattern="[A-Za-z]{3}" title="Three letters, such as EUR" autoComplete="off" className="uppercase" value={value} onChange={e => onChange(e.target.value.toUpperCase())} />
      <datalist id={list}>{CURRENCIES.map(c => <option key={c} value={c} />)}</datalist>
    </>
  );
}

export function CountrySelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { country } = useRegion();
  const options = COUNTRIES.map(c => ({ code: c.code, name: country(c.code) })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}><SelectValue placeholder="Choose a country" /></SelectTrigger>
      <SelectContent>{options.map(o => <SelectItem key={o.code} value={o.code}>{o.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** One line per currency. Different currencies are never added together. */
export function MoneyByCurrency({ totals }: { totals: { currency: string; amount: number }[] }) {
  const { money } = useRegion();
  const sums = new Map<string, number>();
  for (const t of totals) sums.set(t.currency, (sums.get(t.currency) ?? 0) + t.amount);
  if (sums.size === 0) return <span className="text-[20px]">—</span>;
  return <span className="block space-y-1.5 text-[17px] leading-tight sm:text-[20px]">{[...sums].map(([c, n]) => <span key={c} className="block break-words">{money(n, c)}</span>)}</span>;
}

export function Money({ value, currency }: { value: number | null | undefined; currency: string }) {
  const { money } = useRegion();
  return <span className="break-words text-[17px] sm:text-[21px]">{money(value, currency)}</span>;
}

export function FormError({ children }: { children: React.ReactNode }) {
  return children ? <p role="alert" className="text-[13px] text-destructive">{children}</p> : null;
}

export function Confirm({ title, body, action, destructive, onConfirm, onClose }: { title: string; body: React.ReactNode; action: string; destructive?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <AlertDialog open onOpenChange={o => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{body}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className={destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
