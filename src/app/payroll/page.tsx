"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronRight, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, PageSkeleton, PageTabs, Panel } from "@/components/page";
import { useRegion } from "@/components/region";
import { UpgradeNotice, useApi } from "@/components/use-api";
import { Runs } from "@/components/pay/runs";
import { Salaries } from "@/components/pay/salaries";

type Slip = { id: string; month: string; currency: string; gross: number; net: number };

function MyPayslips({ slips }: { slips: Slip[] }) {
  const { money, day } = useRegion();
  return (
    <Panel title="My payslips">
      {slips.length === 0 ? <EmptyState icon={FileText} title="No payslips yet" description="They appear here when HR finalizes payroll for a month." /> : (
        <ul className="divide-y">
          {slips.map(p => (
            <li key={p.id}>
              <Link href={`/payroll/payslips/${p.id}`} className="flex items-center gap-3 px-4 py-3 text-[13px] hover:bg-muted/50">
                <span className="min-w-0 flex-1"><span className="block font-medium">{day(p.month, "month")}</span><span className="block text-[12.5px] text-muted-foreground">Gross {money(p.gross, p.currency)}</span></span>
                <span className="text-[14px] font-medium tabular-nums">{money(p.net, p.currency)}</span>
                <ChevronRight className="h-4 w-4 text-subtle" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function PayrollPage() {
  const { data: session, status } = useSession();
  const isHr = ["ADMIN", "HR"].includes(session?.user?.role ?? "");
  const [tab, setTab] = React.useState<"runs" | "salaries" | "mine">("runs");
  // Loaded for everyone: it also tells us whether payroll is in the plan.
  const mine = useApi<Slip[]>("/api/payroll/payslips");
  if (status === "loading" || (mine.loading && !mine.data)) return <PageSkeleton />;
  const current = isHr ? tab : "mine";
  return (
    <div className="space-y-6">
      <PageHeader title="Payroll" description={isHr ? "Build a draft, check what changed, then finalize. DeltaPro records payments and doesn’t send money." : "Your payslips, month by month."} />
      {mine.error?.status === 402 ? <UpgradeNotice error={mine.error} isAdmin={session?.user?.role === "ADMIN"} /> : (
        <>
          {isHr && <PageTabs value={tab} onChange={setTab} tabs={[{ value: "runs", label: "Runs" }, { value: "salaries", label: "Salaries" }, { value: "mine", label: "My payslips" }]} />}
          {current === "runs" && <Runs onSalaries={() => setTab("salaries")} />}
          {current === "salaries" && <Salaries />}
          {current === "mine" && (mine.data ? <MyPayslips slips={mine.data} /> : <div className="surface"><EmptyState icon={FileText} title="Couldn’t load your payslips" description={mine.error?.message} action={<Button variant="outline" onClick={mine.reload}>Try again</Button>} /></div>)}
        </>
      )}
    </div>
  );
}
