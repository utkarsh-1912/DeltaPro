"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Download, Loader2, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Callout, EmptyState, FieldLabel, PageSkeleton, Panel, PersonAvatar, Stat, StatGrid, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { cn } from "@/lib/utils";
import { CoverageNote } from "./salaries";
import { Confirm, FormError, Money } from "./shared";

type Slip = {
  id: string; user: { id: string; name: string | null; image: string | null; profile: { employeeId: string; department: string | null } | null };
  workingDays: number; paidDays: number; unpaidDays: number; gross: number; totalDeductions: number; reimbursements: number; net: number;
  previousNet: number | null; changes: string[];
};
type Run = {
  id: string; month: string; country: string; currency: string; status: "DRAFT" | "FINALIZED" | "PAID"; fxRate: number | null; paidAt: string | null; processedAt: string;
  totals: { people?: number; gross?: number; deductions?: number; reimbursements?: number; net?: number; employerContributions?: number; employerCost?: number };
  coverage: { calculates: string; leavesOut: string; taxYear: string; reviewed: string }; packName: string; exports: { id: string; label: string }[];
  reportingCurrency: string; reporting: { gross: number; net: number; employerCost: number } | null; previousMonth: string | null;
  payslips: Slip[]; gone: { id: string; name: string | null; previousNet: number }[];
  exceptions: { userId: string; name: string | null; message: string }[];
  leftOut: { people: { id: string; name: string | null; reason: string }[]; claims: { id: string; name: string | null; title: string; amount: number; currency: string; reason: string }[] };
};

const STEPS = ["Changes", "Exceptions", "Confirm"] as const;

function Changes({ run }: { run: Run }) {
  const { money, day } = useRegion();
  const [all, setAll] = React.useState(false);
  const changed = run.payslips.filter(p => p.changes.length > 0);
  const rows = all || !run.previousMonth ? run.payslips : changed;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-[13px] text-muted-foreground">
        <p>{run.previousMonth ? `${changed.length} of ${run.payslips.length} changed since ${day(run.previousMonth, "month")}.` : "There is no finalized run for the month before, so check every line."}</p>
        {run.previousMonth && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show changes only" : "Show everyone"}</Button>}
      </div>
      {rows.length === 0 && run.gone.length === 0 ? <EmptyState icon={Check} title="Nothing changed" description="Everyone is paid the same as last month." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b"><tr><th className="table-head">Person</th><th className="table-head">What changed</th><th className="table-head text-right">Last month</th><th className="table-head text-right">Net pay</th><th className="table-head text-right">Difference</th></tr></thead>
            <tbody>
              {rows.map(p => {
                const diff = p.previousNet === null ? null : Math.round((p.net - p.previousNet) * 100) / 100;
                return (
                  <tr key={p.id} className="table-row">
                    <td className="table-cell"><Link href={`/payroll/payslips/${p.id}`} className="flex items-center gap-2.5 font-medium hover:underline"><PersonAvatar name={p.user.name} image={p.user.image} size="sm" />{p.user.name}</Link></td>
                    <td className="table-cell min-w-40 text-muted-foreground">{p.changes.join(". ") || (run.previousMonth ? "No change" : "—")}</td>
                    <td className="table-cell whitespace-nowrap text-right tabular-nums text-muted-foreground">{money(p.previousNet, run.currency)}</td>
                    <td className="table-cell whitespace-nowrap text-right font-medium tabular-nums">{money(p.net, run.currency)}</td>
                    <td className={cn("table-cell whitespace-nowrap text-right tabular-nums", diff ? "font-medium" : "text-muted-foreground")}>{diff === null ? "—" : `${diff > 0 ? "+" : ""}${money(diff, run.currency)}`}</td>
                  </tr>
                );
              })}
              {run.gone.map(p => (
                <tr key={p.id} className="table-row">
                  <td className="table-cell"><span className="flex items-center gap-2.5 font-medium"><PersonAvatar name={p.name} size="sm" />{p.name}</span></td>
                  <td className="table-cell text-warning">Not in this run</td>
                  <td className="table-cell whitespace-nowrap text-right tabular-nums text-muted-foreground">{money(p.previousNet, run.currency)}</td>
                  <td className="table-cell text-right">—</td><td className="table-cell text-right">—</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Exceptions({ run }: { run: Run }) {
  const { money } = useRegion();
  const byMessage = new Map<string, string[]>();
  for (const e of run.exceptions) byMessage.set(e.message, [...(byMessage.get(e.message) ?? []), e.name ?? "Someone"]);
  const { people, claims } = run.leftOut;
  if (!byMessage.size && !people.length && !claims.length) return <EmptyState icon={Check} title="Nothing to look at" description="No warnings, and nobody was left out." />;
  return (
    <div className="divide-y">
      {byMessage.size > 0 && (
        <section className="p-4">
          <h3 className="text-[13.5px] font-medium">To check</h3>
          <ul className="mt-2 space-y-2.5">{[...byMessage].map(([message, names]) => <li key={message} className="flex gap-2.5 text-[13px]"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span>{message}<span className="block text-[12.5px] text-muted-foreground">{names.join(", ")}</span></span></li>)}</ul>
        </section>
      )}
      {people.length > 0 && (
        <section className="p-4">
          <h3 className="text-[13.5px] font-medium">People left out</h3>
          <ul className="mt-2 divide-y rounded-lg border text-[13px]">{people.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2"><span>{p.name}</span><span className="text-muted-foreground">{p.reason}</span></li>)}</ul>
        </section>
      )}
      {claims.length > 0 && (
        <section className="p-4">
          <h3 className="text-[13.5px] font-medium">Expense claims left out</h3>
          <ul className="mt-2 divide-y rounded-lg border text-[13px]">{claims.map(c => <li key={c.id} className="px-3 py-2"><span className="flex flex-wrap justify-between gap-x-4"><span>{c.name}: {c.title}</span><span className="tabular-nums">{money(c.amount, c.currency)}</span></span><span className="block text-[12.5px] text-muted-foreground">{c.reason}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function Finalize({ run, busy, onFinalize, error }: { run: Run; busy: boolean; onFinalize: (fxRate: number | null) => void; error: string | null }) {
  const { money, day, country } = useRegion();
  const differs = run.currency !== run.reportingCurrency;
  const [rate, setRate] = React.useState("");
  const [checked, setChecked] = React.useState(false);
  const fx = Number(rate);
  return (
    <form className="max-w-xl space-y-4 p-4" onSubmit={e => { e.preventDefault(); onFinalize(differs ? fx : null); }}>
      <p className="text-[13.5px]">You are about to finalize {day(run.month, "month")} for {country(run.country)}: {run.totals.people} {run.totals.people === 1 ? "person" : "people"}, {money(run.totals.net, run.currency)} net pay.</p>
      <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
        <li>Payslips are published and each person is told.</li>
        <li>The expense claims in them are marked as reimbursed.</li>
        <li>Nothing can be changed or undone afterwards.</li>
        <li>DeltaPro doesn’t send the money. Pay from your bank, then mark the run as paid.</li>
      </ul>
      {differs && (
        <div className="space-y-1.5">
          <FieldLabel htmlFor="fx">1 {run.currency} in {run.reportingCurrency}</FieldLabel>
          <Input id="fx" type="number" inputMode="decimal" min="0.00000001" max="1000000000" step="any" required className="max-w-56" value={rate} onChange={e => setRate(e.target.value)} />
          <p className="text-[12px] text-muted-foreground">Use the rate from your bank or accountant. It is only for reports in {run.reportingCurrency}, and is fixed once you finalize.{fx > 0 && ` Employer cost: ${money((run.totals.employerCost ?? 0) * fx, run.reportingCurrency)}.`}</p>
        </div>
      )}
      <CoverageNote name={run.packName === "Other countries" ? "this" : run.packName} coverage={run.coverage} />
      <label className="flex items-start gap-2.5 text-[13px]"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={v => setChecked(v === true)} />I have checked the changes, the exceptions and what isn’t covered.</label>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={busy || !checked || (differs && !(fx > 0))}>{busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Finalize and publish payslips</Button>
    </form>
  );
}

function Payslips({ run }: { run: Run }) {
  const { money } = useRegion();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead className="border-b"><tr><th className="table-head">Person</th><th className="table-head text-right">Unpaid days</th><th className="table-head text-right">Gross</th><th className="table-head text-right">Deductions</th><th className="table-head text-right">Expenses</th><th className="table-head text-right">Net pay</th><th className="table-head"><span className="sr-only">Payslip</span></th></tr></thead>
        <tbody>
          {run.payslips.map(p => (
            <tr key={p.id} className="table-row">
              <td className="table-cell"><div className="flex items-center gap-2.5"><PersonAvatar name={p.user.name} image={p.user.image} size="sm" /><div><p className="font-medium">{p.user.name}</p><p className="text-[12px] text-muted-foreground">{p.user.profile?.employeeId}</p></div></div></td>
              <td className="table-cell text-right tabular-nums">{p.unpaidDays || "—"}</td>
              {[p.gross, p.totalDeductions, p.reimbursements].map((n, i) => <td key={i} className="table-cell whitespace-nowrap text-right tabular-nums">{n ? money(n, run.currency) : "—"}</td>)}
              <td className="table-cell whitespace-nowrap text-right font-medium tabular-nums">{money(p.net, run.currency)}</td>
              <td className="table-cell text-right"><Button asChild size="sm" variant="ghost"><Link href={`/payroll/payslips/${p.id}`} aria-label={`Payslip for ${p.user.name}`}>Payslip</Link></Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One run: totals first, then either the review steps (draft) or the payslips. */
export function RunView({ runId, onBack, onChanged }: { runId: string; onBack: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const { money, day, country } = useRegion();
  const { data: run, error, loading, reload } = useApi<Run>(`/api/payroll/runs/${runId}`);
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<"delete" | "pay" | null>(null);
  const back = <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> All runs</Button>;
  if (loading && !run) return <PageSkeleton />;
  if (!run) return <div className="space-y-4">{back}<div className="surface"><EmptyState icon={TriangleAlert} title="Couldn’t load this run" description={error?.message} action={<Button variant="outline" onClick={reload}>Try again</Button>} /></div></div>;

  const act = async (label: string, done: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setFailed(null);
    try {
      await fn();
      toast({ title: done });
      onChanged();
      if (label === "delete") return onBack();
      if (label === "rebuild") setStep(0);
      await reload();
    } catch (e: any) {
      setFailed(e.message);
    } finally {
      setBusy(null);
    }
  };
  const patch = (json: object) => api(`/api/payroll/runs/${run.id}`, { method: "PATCH", json });
  const draft = run.status === "DRAFT";
  const toCheck = run.exceptions.length + run.leftOut.people.length + run.leftOut.claims.length;
  const t = run.totals;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {back}
        <h2 className="section-title">{country(run.country)}, {day(run.month, "month")}</h2>
        <StatusPill status={run.status} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><a href={`/api/payroll/runs/${run.id}/register`}><Download /> Register CSV</a></Button>
          {run.exports.map(x => <Button key={x.id} asChild variant="outline" size="sm"><a href={`/api/payroll/runs/${run.id}/register?export=${x.id}`}><Download /> {x.label}</a></Button>)}
          {draft && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act("rebuild", "Draft rebuilt", () => api("/api/payroll/runs", { method: "POST", json: { month: run.month, country: run.country, currency: run.currency } }))}>{busy === "rebuild" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Rebuild draft</Button>}
          {draft && <Button size="icon" variant="ghost" className="h-7 w-7" disabled={!!busy} aria-label="Delete draft" onClick={() => setAsking("delete")}><Trash2 /></Button>}
          {run.status === "FINALIZED" && <Button size="sm" disabled={!!busy} onClick={() => setAsking("pay")}>{busy === "pay" ? <Loader2 className="animate-spin" /> : <Check />} Mark as paid</Button>}
        </div>
      </div>
      <StatGrid>
        <Stat label="Net pay" value={<Money value={t.net} currency={run.currency} />} hint={`${t.people ?? 0} ${t.people === 1 ? "person" : "people"}`} />
        <Stat label="Gross" value={<Money value={t.gross} currency={run.currency} />} hint={t.reimbursements ? `plus ${money(t.reimbursements, run.currency)} expenses` : undefined} />
        <Stat label="Deductions" value={<Money value={t.deductions} currency={run.currency} />} />
        <Stat label="Employer cost" value={<Money value={t.employerCost} currency={run.currency} />} hint={run.reporting && run.currency !== run.reportingCurrency ? `${money(run.reporting.employerCost, run.reportingCurrency)} at ${run.fxRate}` : "Gross plus employer contributions"} />
      </StatGrid>
      {failed && step !== 2 && <Callout tone="danger" title="That didn’t work"><span role="alert">{failed}</span></Callout>}
      {draft ? (
        <Panel>
          <ol className="flex flex-wrap gap-1 border-b p-2" aria-label="Review steps">
            {STEPS.map((s, i) => (
              <li key={s}>
                <button type="button" aria-current={step === i ? "step" : undefined} onClick={() => setStep(i)} className={cn("flex h-8 items-center gap-2 rounded-md px-2.5 text-[13px] font-medium", step === i ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}>
                  <span className="kbd">{i + 1}</span>{s}{i === 1 && toCheck > 0 && <span className="text-[12px] tabular-nums text-warning">{toCheck}</span>}
                </button>
              </li>
            ))}
          </ol>
          {step === 0 ? <Changes run={run} /> : step === 1 ? <Exceptions run={run} /> : <Finalize run={run} busy={busy === "finalize"} error={failed} onFinalize={fxRate => act("finalize", "Payroll finalized", () => patch({ action: "finalize", fxRate }))} />}
          <div className="flex justify-between border-t p-3">
            <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft /> Back</Button>
            {step < 2 && <Button onClick={() => setStep(step + 1)}>Next: {STEPS[step + 1].toLowerCase()} <ArrowRight /></Button>}
          </div>
        </Panel>
      ) : (
        <>
          <Panel title="Payslips" description={run.status === "PAID" ? `Marked as paid on ${run.paidAt ? day(run.paidAt.slice(0, 10)) : "an earlier day"}.` : "Published. Send the money from your bank, then mark the run as paid."}><Payslips run={run} /></Panel>
          <CoverageNote name={run.packName === "Other countries" ? "this" : run.packName} coverage={run.coverage} />
        </>
      )}
      {asking === "delete" && <Confirm destructive title="Delete this draft?" body="The draft and its payslips are deleted. Salaries, leave and expense claims stay as they are, so you can build it again." action="Delete draft" onClose={() => setAsking(null)} onConfirm={() => act("delete", "Draft deleted", () => api(`/api/payroll/runs/${run.id}`, { method: "DELETE" }))} />}
      {asking === "pay" && <Confirm title="Have you sent the money?" body={`This records that ${money(t.net, run.currency)} was paid. DeltaPro doesn’t send it. It can’t be undone.`} action="Mark as paid" onClose={() => setAsking(null)} onConfirm={() => act("pay", "Marked as paid", () => patch({ action: "pay" }))} />}
    </div>
  );
}
