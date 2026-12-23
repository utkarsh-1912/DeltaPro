"use client";

import * as React from "react";
import { Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageSkeleton, Panel, PersonAvatar, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { CountrySelect, CurrencyInput, FormError, amountStep } from "./shared";

type Coverage = { calculates: string; leavesOut: string; taxYear: string; reviewed: string };
type Field = { key: string; label: string; type: "percent" | "boolean" | "select" | "lines"; default: unknown; options?: { value: string; label: string }[]; help?: string };
type Pack = { id: string; country: string | null; currency: string | null; name: string; coverage: Coverage; amount: { label: string; help: string }; settings: Field[]; identifiers: { key: string; label: string; rule: string }[] };
type Salary = { country: string; currency: string; annualAmount: number; settings: Record<string, unknown>; identifiers: Record<string, string>; monthlyGross: number | null };
type Person = { id: string; name: string | null; email: string; image: string | null; profile: { department: string | null; designation: string | null } | null; suggested: { country: string; currency: string }; salary: Salary | null };
type EntryLine = { label: string; kind: "fixed" | "percent"; value: string };

/** What a pack works out and what it doesn't. Shown wherever its figures are used. */
export function CoverageNote({ name, coverage }: { name: string; coverage: Coverage }) {
  const { day } = useRegion();
  return (
    <Callout tone="warn" title={`What ${name} payroll covers`}>
      <p><span className="font-medium text-foreground">Works out:</span> {coverage.calculates}</p>
      <p className="mt-1"><span className="font-medium text-foreground">Leaves out:</span> {coverage.leavesOut}</p>
      <p className="mt-1">Tax year: {coverage.taxYear}. Last reviewed {day(coverage.reviewed)}.</p>
    </Callout>
  );
}

function LinesField({ field, value, onChange }: { field: Field; value: EntryLine[]; onChange: (v: EntryLine[]) => void }) {
  const set = (i: number, patch: Partial<EntryLine>) => onChange(value.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <fieldset className="space-y-2">
      <legend className="text-[12.5px] font-medium">{field.label}</legend>
      {field.help && <p className="text-[12px] text-muted-foreground">{field.help}</p>}
      {value.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_140px_110px_auto]">
          <Input aria-label={`${field.label}, line ${i + 1}: name`} placeholder="Name on the payslip" required maxLength={60} value={l.label} onChange={e => set(i, { label: e.target.value })} />
          <Button type="button" variant="ghost" size="icon" className="sm:order-last" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 /></Button>
          <Select value={l.kind} onValueChange={v => set(i, { kind: v as EntryLine["kind"] })}>
            <SelectTrigger aria-label={`${field.label}, line ${i + 1}: type`}><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="percent">% of gross</SelectItem><SelectItem value="fixed">Fixed amount</SelectItem></SelectContent>
          </Select>
          <Input aria-label={`${field.label}, line ${i + 1}: value`} type="number" min={0} max={l.kind === "percent" ? 100 : undefined} step="any" required value={l.value} onChange={e => set(i, { value: e.target.value })} />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={value.length >= 20} onClick={() => onChange([...value, { label: "", kind: "percent", value: "" }])}><Plus /> Add a line</Button>
    </fieldset>
  );
}

/** Settings as the form holds them: numbers as text, so a field can be emptied while typing. */
const toForm = (pack: Pack, saved: Record<string, unknown>) => Object.fromEntries(pack.settings.map(f => {
  const v = saved[f.key] ?? f.default;
  return [f.key, f.type === "percent" ? String(v) : f.type === "lines" ? (v as { label: string; kind: "fixed" | "percent"; value: number }[]).map(l => ({ ...l, value: String(l.value) })) : v];
})) as Record<string, any>;
const fromForm = (pack: Pack, form: Record<string, any>) => Object.fromEntries(pack.settings.map(f => [
  f.key, f.type === "percent" ? Number(form[f.key]) : f.type === "lines" ? (form[f.key] as EntryLine[]).map(l => ({ ...l, value: Number(l.value) })) : form[f.key],
]));

function SalaryDialog({ person, packs, onClose, onSaved }: { person: Person; packs: Pack[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const saved = person.salary;
  const packOf = (country: string) => packs.find(p => p.country === country) ?? packs.find(p => p.country === null)!;
  const [country, setCountry] = React.useState(saved?.country ?? person.suggested.country);
  const [currency, setCurrency] = React.useState(saved?.currency ?? packOf(country).currency ?? person.suggested.currency);
  const [amount, setAmount] = React.useState(saved ? String(saved.annualAmount) : "");
  const pack = packOf(country);
  const [settings, setSettings] = React.useState(() => toForm(pack, saved?.settings ?? {}));
  const [identifiers, setIdentifiers] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const kept = saved?.country === country ? saved.identifiers : {};
  const set = (key: string, value: unknown) => setSettings(s => ({ ...s, [key]: value }));

  const changeCountry = (next: string) => {
    const nextPack = packOf(next);
    setCountry(next);
    if (nextPack.currency) setCurrency(nextPack.currency);
    if (nextPack.id !== pack.id) setSettings(toForm(nextPack, saved?.country === next ? saved.settings : {}));
    setIdentifiers({});
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const typed = Object.fromEntries(Object.entries(identifiers).filter(([, v]) => v.trim()));
      await api(`/api/payroll/salaries/${person.id}`, { method: "PUT", json: { country, currency, annualAmount: Number(amount), settings: fromForm(pack, settings), identifiers: typed } });
      toast({ title: "Salary saved", description: person.name ?? person.email });
      onSaved();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };
  const inputs = pack.settings.filter(f => f.type === "percent" || f.type === "select");
  const switches = pack.settings.filter(f => f.type === "boolean");
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader><DialogTitle>Salary for {person.name ?? person.email}</DialogTitle><DialogDescription>Used from the next draft you build. Finalized payslips don’t change.</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="sal-country">Country</FieldLabel><CountrySelect id="sal-country" value={country} onChange={changeCountry} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="sal-currency">Currency</FieldLabel><CurrencyInput id="sal-currency" value={currency} onChange={setCurrency} disabled={!!pack.currency} /></div>
            <div className="space-y-1.5 sm:col-span-2">
              <FieldLabel htmlFor="sal-amount">{pack.amount.label}</FieldLabel>
              <Input id="sal-amount" type="number" inputMode="decimal" min={0} step={amountStep(currency)} required value={amount} onChange={e => setAmount(e.target.value)} />
              <p className="text-[12px] text-muted-foreground">{pack.amount.help}</p>
            </div>
          </div>
          {saved && saved.country !== country && Object.keys(saved.identifiers).length > 0 && <Callout tone="warn">Saving under another country deletes the tax and bank details saved for this person.</Callout>}
          {inputs.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              {inputs.map(f => (
                <div key={f.key} className="space-y-1.5">
                  <FieldLabel htmlFor={`sal-${f.key}`}>{f.label}</FieldLabel>
                  {f.type === "percent" ? <Input id={`sal-${f.key}`} type="number" min={0} max={100} step="any" required value={settings[f.key]} onChange={e => set(f.key, e.target.value)} /> : (
                    <Select value={settings[f.key]} onValueChange={v => set(f.key, v)}>
                      <SelectTrigger id={`sal-${f.key}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{f.options?.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                    </Select>
                  )}
                  {f.help && <p className="text-[12px] text-muted-foreground">{f.help}</p>}
                </div>
              ))}
            </div>
          )}
          {switches.length > 0 && (
            <div className="divide-y rounded-lg border">
              {switches.map(f => (
                <div key={f.key} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                  <label htmlFor={`sal-${f.key}`} className="text-[13px]">{f.label}{f.help && <span className="block text-[12px] text-muted-foreground">{f.help}</span>}</label>
                  <Switch id={`sal-${f.key}`} checked={!!settings[f.key]} onCheckedChange={v => set(f.key, v)} />
                </div>
              ))}
            </div>
          )}
          {pack.settings.filter(f => f.type === "lines").map(f => <LinesField key={f.key} field={f} value={settings[f.key]} onChange={v => set(f.key, v)} />)}
          <fieldset className="space-y-3">
            <legend className="text-[12.5px] font-medium">Tax and bank details</legend>
            <p className="text-[12px] text-muted-foreground">Encrypted, and never shown in full again. Leave a field empty to keep what is saved.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {pack.identifiers.map(f => (
                <div key={f.key} className="space-y-1.5">
                  <FieldLabel htmlFor={`sal-id-${f.key}`}>{f.label}</FieldLabel>
                  <Input id={`sal-id-${f.key}`} autoComplete="off" maxLength={60} placeholder={kept[f.key] ? `${kept[f.key]} saved` : undefined} value={identifiers[f.key] ?? ""} onChange={e => setIdentifiers(s => ({ ...s, [f.key]: e.target.value }))} />
                </div>
              ))}
            </div>
          </fieldset>
          <CoverageNote name={pack.id === "GENERIC" ? "this country’s" : pack.name} coverage={pack.coverage} />
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Save salary</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Salaries() {
  const { money, country } = useRegion();
  const list = useApi<{ people: Person[]; packs: Pack[] }>("/api/payroll/salaries");
  const [editing, setEditing] = React.useState<Person | null>(null);
  if (list.loading && !list.data) return <PageSkeleton />;
  if (!list.data) return <div className="surface"><EmptyState icon={Users} title="Couldn’t load salaries" description={list.error?.message} action={<Button variant="outline" onClick={list.reload}>Try again</Button>} /></div>;
  const { people, packs } = list.data;
  const missing = people.filter(p => !p.salary).length;
  return (
    <Panel title="Salaries" description={missing ? `${missing} ${missing === 1 ? "person has" : "people have"} no salary yet and won’t be in payroll.` : "Employees only. Contractors send invoices."}>
      {people.length === 0 ? <EmptyState icon={Users} title="No employees yet" description="Add people in the directory first." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b"><tr><th className="table-head">Person</th><th className="table-head">Country</th><th className="table-head text-right">Yearly</th><th className="table-head text-right">Monthly gross</th><th className="table-head"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {people.map(p => (
                <tr key={p.id} className="table-row">
                  <td className="table-cell"><div className="flex items-center gap-2.5"><PersonAvatar name={p.name} image={p.image} size="sm" /><div className="min-w-0"><p className="font-medium">{p.name ?? p.email}</p><p className="text-[12px] text-muted-foreground">{p.profile?.designation ?? p.profile?.department ?? p.email}</p></div></div></td>
                  <td className="table-cell text-muted-foreground">{country(p.salary?.country ?? p.suggested.country)}</td>
                  <td className="table-cell whitespace-nowrap text-right tabular-nums">{p.salary ? money(p.salary.annualAmount, p.salary.currency) : <StatusPill status="PENDING" label="Not set" />}</td>
                  <td className="table-cell whitespace-nowrap text-right tabular-nums">{p.salary ? money(p.salary.monthlyGross, p.salary.currency) : "—"}</td>
                  <td className="table-cell text-right"><Button size="sm" variant="ghost" aria-label={`${p.salary ? "Edit" : "Set"} salary for ${p.name ?? p.email}`} onClick={() => setEditing(p)}><Pencil /> {p.salary ? "Edit" : "Set salary"}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <SalaryDialog key={editing.id} person={editing} packs={packs} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
    </Panel>
  );
}
