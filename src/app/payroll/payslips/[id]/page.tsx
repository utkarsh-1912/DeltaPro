"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageSkeleton, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { UpgradeNotice, useApi } from "@/components/use-api";
import type { PayLine } from "@/components/pay/shared";

type Payslip = {
  month: string; currency: string; published: boolean; employer: string; workingDays: number; paidDays: number; unpaidDays: number;
  earnings: PayLine[]; deductions: PayLine[]; employerContributions: PayLine[];
  gross: number; totalDeductions: number; reimbursements: number; net: number;
  run: { status: string; country: string; paidAt: string | null };
  user: { name: string | null; email: string; profile: { employeeId?: string; department?: string | null; designation?: string | null; dateOfJoining?: string } };
  identifiers: { label: string; value: string }[];
  coverage: { leavesOut: string; taxYear: string };
};

function Lines({ title, lines, total, totalLabel, currency }: { title: string; lines: PayLine[]; total?: number; totalLabel?: string; currency: string }) {
  const { money } = useRegion();
  return (
    <section>
      <h2 className="border-b pb-2 text-[13px] font-semibold">{title}</h2>
      <dl className="text-[13px]">
        {lines.length === 0 && <div className="py-2 text-muted-foreground">None</div>}
        {lines.map(l => <div key={l.code} className="flex justify-between gap-4 border-b border-dashed py-2"><dt>{l.label}</dt><dd className="whitespace-nowrap tabular-nums">{money(l.amount, currency)}</dd></div>)}
        {total !== undefined && <div className="flex justify-between gap-4 pt-2.5 font-semibold"><dt>{totalLabel}</dt><dd className="whitespace-nowrap tabular-nums">{money(total, currency)}</dd></div>}
      </dl>
    </section>
  );
}

/** Printable payslip. The browser's print dialog can save it as a PDF. */
export default function PayslipPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { money, day, country } = useRegion();
  const { data: p, error, loading, reload } = useApi<Payslip>(`/api/payroll/payslips/${id}`);
  if (error?.status === 402) return <UpgradeNotice error={error} isAdmin={session?.user?.role === "ADMIN"} />;
  if (loading && !p) return <PageSkeleton />;
  if (!p) return <div className="surface"><EmptyState icon={FileText} title="Couldn’t open this payslip" description={error?.message} action={<div className="flex gap-2"><Button asChild variant="ghost"><Link href="/payroll">Go to payroll</Link></Button><Button variant="outline" onClick={reload}>Try again</Button></div>} /></div>;

  const job = p.user.profile;
  const facts = [
    ["Employee ID", job.employeeId], ["Job title", job.designation], ["Department", job.department],
    ["Joined", job.dateOfJoining && day(job.dateOfJoining)], ["Country", country(p.run.country)],
    ["Paid days", `${p.paidDays}${p.unpaidDays ? `, ${p.unpaidDays} unpaid` : ""}`],
    ...p.identifiers.map(i => [i.label, i.value]),
  ].filter((f): f is [string, string] => !!f[1]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Button asChild variant="ghost" size="sm"><Link href="/payroll"><ArrowLeft /> Payroll</Link></Button>
        <Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
      </div>
      <article className="surface space-y-6 p-5 sm:p-8 print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-5">
          <div><p className="text-[13px] text-muted-foreground">{p.employer}</p><h1 className="page-title mt-1">Payslip for {day(p.month, "month")}</h1></div>
          {!p.published && <StatusPill status="DRAFT" label="Draft, not published" />}
        </header>
        <section className="space-y-4">
          <div><p className="text-[15px] font-semibold">{p.user.name}</p><p className="text-[13px] text-muted-foreground">{p.user.email}</p></div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">{facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[12px] text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words text-[13px]">{v}</dd></div>)}</dl>
        </section>
        <div className="grid gap-6 sm:grid-cols-2">
          <Lines title="Earnings" lines={p.earnings} total={p.gross} totalLabel="Gross pay" currency={p.currency} />
          <Lines title="Deductions" lines={p.deductions} total={p.totalDeductions} totalLabel="Total deductions" currency={p.currency} />
        </div>
        <dl className="space-y-2 rounded-lg border bg-accent px-4 py-3.5 text-accent-foreground">
          {p.reimbursements > 0 && <div className="flex justify-between gap-4 text-[13px]"><dt>Expenses paid back</dt><dd className="tabular-nums">{money(p.reimbursements, p.currency)}</dd></div>}
          <div className="flex flex-wrap items-baseline justify-between gap-x-4"><dt className="text-[14px] font-semibold">Net pay</dt><dd className="text-[22px] font-semibold tabular-nums">{money(p.net, p.currency)}</dd></div>
        </dl>
        {p.employerContributions.length > 0 && <Lines title="Paid by the employer, not part of net pay" lines={p.employerContributions} currency={p.currency} />}
        <footer className="space-y-1 border-t pt-4 text-[12px] text-muted-foreground">
          <p>{p.run.status === "PAID" && p.run.paidAt ? `Marked as paid on ${day(p.run.paidAt.slice(0, 10))}.` : "Not marked as paid yet."} All amounts are in {p.currency}.</p>
          <p>Not included: {p.coverage.leavesOut}</p>
        </footer>
      </article>
    </div>
  );
}
