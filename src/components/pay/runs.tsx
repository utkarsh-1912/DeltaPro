"use client";

import * as React from "react";
import { Banknote, Download, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageSkeleton, Panel, Stat, StatGrid, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { cn } from "@/lib/utils";
import { RunView } from "./run-view";
import { FormError, Money, addMonths } from "./shared";

type RunRow = { id: string; month: string; country: string; currency: string; status: string; totals: { people: number; gross: number; net: number; employerCost: number }; reporting: { net: number; employerCost: number } | null };
type Group = { country: string; currency: string; people: number };
type RunList = { currency: string; thisMonth: string; runs: RunRow[]; groups: Group[]; year: { runs: number; notConverted: number; gross: number; net: number; employerCost: number } };

const keyOf = (g: { country: string; currency: string }) => `${g.country}:${g.currency}`;

function NewRun({ data, initial, onClose, onBuilt }: { data: RunList; initial?: { month: string; group: string }; onClose: () => void; onBuilt: (id: string) => void }) {
  const { toast } = useToast();
  const { country } = useRegion();
  const [month, setMonth] = React.useState(initial?.month ?? addMonths(data.thisMonth, -1));
  const [group, setGroup] = React.useState(initial?.group ?? keyOf(data.groups[0]));
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const build = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const [code, currency] = group.split(":");
      const run = await api("/api/payroll/runs", { method: "POST", json: { month, country: code, currency } });
      toast({ title: "Draft built", description: `${run.payslips.length} ${run.payslips.length === 1 ? "payslip" : "payslips"} to review.` });
      onBuilt(run.id);
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={build} className="space-y-4">
          <DialogHeader><DialogTitle>Build a payroll draft</DialogTitle><DialogDescription>One draft per month, country and currency. Nobody sees it until you finalize.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="run-month">Month</FieldLabel><Input id="run-month" type="month" required placeholder="2027-01" pattern="\d{4}-\d{2}" value={month} onChange={e => setMonth(e.target.value)} /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="run-group">Who to pay</FieldLabel>
            <Select value={group} onValueChange={setGroup}><SelectTrigger id="run-group"><SelectValue /></SelectTrigger>
              <SelectContent>{data.groups.map(g => <SelectItem key={keyOf(g)} value={keyOf(g)}>{country(g.country)}, {g.currency} ({g.people} {g.people === 1 ? "person" : "people"})</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <FormError>{error}</FormError>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Build draft</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CELL: Record<string, string> = { DRAFT: "border-warning/40 bg-warning/10 text-warning", FINALIZED: "border-primary/40 bg-accent text-accent-foreground", PAID: "border-success/40 bg-success/10 text-success" };
const WORD: Record<string, string> = { DRAFT: "Draft", FINALIZED: "Finalized", PAID: "Paid" };

/** Twelve months across, a row per country and currency. Empty past months are the ones to look for. */
function RunCalendar({ data, onOpen, onNew }: { data: RunList; onOpen: (id: string) => void; onNew: (month: string, group: string) => void }) {
  const { region, country, day } = useRegion();
  const short = new Intl.DateTimeFormat(region.locale, { month: "short", timeZone: "UTC" });
  const months = Array.from({ length: 12 }, (_, i) => addMonths(data.thisMonth, i - 11));
  const byKey = new Map(data.runs.map(r => [`${r.month}:${keyOf(r)}`, r]));
  const active = new Set(data.groups.map(keyOf));
  const rows = [...new Map([...data.groups, ...data.runs.filter(r => r.month >= months[0])].map(g => [keyOf(g), { country: g.country, currency: g.currency }])).values()];
  return (
    <Panel title="Last 12 months" description="Each run by country and currency.">
      <div className="overflow-x-auto p-3">
        <table className="w-full min-w-[820px] border-separate border-spacing-1 text-[12px]">
          <thead><tr><th scope="col" className="sticky left-0 bg-card text-left font-medium text-muted-foreground">Country</th>{months.map(m => <th key={m} scope="col" className="font-medium text-muted-foreground" title={day(m, "month")}>{short.format(new Date(`${m}-01T00:00:00Z`))}</th>)}</tr></thead>
          <tbody>
            {rows.map(g => (
              <tr key={keyOf(g)}>
                <th scope="row" className="sticky left-0 whitespace-nowrap bg-card pr-3 text-left font-medium">{country(g.country)} <span className="font-normal text-muted-foreground">{g.currency}</span></th>
                {months.map(m => {
                  const run = byKey.get(`${m}:${keyOf(g)}`);
                  const label = `${country(g.country)}, ${day(m, "month")}`;
                  return (
                    <td key={m} className="p-0">
                      {run ? <button type="button" onClick={() => onOpen(run.id)} aria-label={`${label}: ${WORD[run.status]}`} className={cn("h-8 w-full rounded-md border px-1 text-[11px] font-medium", CELL[run.status])}>{WORD[run.status]}</button>
                        : active.has(keyOf(g)) ? <button type="button" onClick={() => onNew(m, keyOf(g))} aria-label={`${label}: no run. Build a draft`} className="flex h-8 w-full items-center justify-center rounded-md border border-dashed text-subtle hover:border-ring/50 hover:text-foreground"><Plus className="h-3.5 w-3.5" /></button>
                          : <span className="block h-8" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function Runs({ onSalaries }: { onSalaries: () => void }) {
  const { money, day, country } = useRegion();
  const list = useApi<RunList>("/api/payroll/runs");
  const [open, setOpen] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState<{ month: string; group: string } | "new" | null>(null);
  if (open) return <RunView key={open} runId={open} onBack={() => setOpen(null)} onChanged={list.reload} />;
  if (list.loading && !list.data) return <PageSkeleton />;
  const data = list.data;
  if (!data) return <div className="surface"><EmptyState icon={Banknote} title="Couldn’t load payroll" description={list.error?.message} action={<Button variant="outline" onClick={list.reload}>Try again</Button>} /></div>;
  if (!data.groups.length && !data.runs.length) return <div className="surface"><EmptyState icon={Banknote} title="No salaries yet" description="Payroll pays employees who have a salary. Add the first one to start." action={<Button onClick={onSalaries}>Add salaries</Button>} /></div>;
  const { year } = data;
  const waiting = data.runs.filter(r => r.status === "FINALIZED");
  const drafts = data.runs.filter(r => r.status === "DRAFT");
  return (
    <div className="space-y-5">
      <StatGrid>
        <Stat label="Employer cost, last 12 months" value={<Money value={year.employerCost} currency={data.currency} />} hint={`${year.runs} finalized ${year.runs === 1 ? "run" : "runs"}`} />
        <Stat label="Net pay, last 12 months" value={<Money value={year.net} currency={data.currency} />} hint="Converted at each run’s fixed rate" />
        <Stat label="Drafts to review" value={drafts.length} tone={drafts.length ? "warn" : "default"} />
        <Stat label="Finalized, not paid" value={waiting.length} tone={waiting.length ? "warn" : "default"} />
      </StatGrid>
      {year.notConverted > 0 && <p className="text-[12.5px] text-muted-foreground">{year.notConverted} {year.notConverted === 1 ? "run isn’t" : "runs aren’t"} in these totals, because {year.notConverted === 1 ? "it has" : "they have"} no rate to {data.currency}.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="outline"><a href={`/api/payroll/export?month=${addMonths(data.thisMonth, -1)}`}><Download /> Attendance for {day(addMonths(data.thisMonth, -1), "month")}</a></Button>
        <Button disabled={!data.groups.length} onClick={() => setCreating("new")}><Plus /> Build a draft</Button>
      </div>
      <RunCalendar data={data} onOpen={setOpen} onNew={(month, group) => setCreating({ month, group })} />
      <Panel title="All runs">
        {data.runs.length === 0 ? <EmptyState icon={Banknote} title="No runs yet" description="Build a draft for a month, review it, then finalize." /> : (
          <ul className="divide-y">
            {data.runs.map(r => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left text-[13px] hover:bg-muted/50">
                  <span className="min-w-0 flex-1 basis-48"><span className="block font-medium">{day(r.month, "month")}</span><span className="block text-[12.5px] text-muted-foreground">{country(r.country)}, {r.totals.people} {r.totals.people === 1 ? "person" : "people"}</span></span>
                  <span className="text-right tabular-nums"><span className="block font-medium">{money(r.totals.net, r.currency)}</span>{r.reporting && r.currency !== data.currency && <span className="block text-[12px] text-muted-foreground">{money(r.reporting.net, data.currency)}</span>}</span>
                  <StatusPill status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {creating && <NewRun data={data} initial={creating === "new" ? undefined : creating} onClose={() => setCreating(null)} onBuilt={id => { setCreating(null); setOpen(id); list.reload(); }} />}
    </div>
  );
}
