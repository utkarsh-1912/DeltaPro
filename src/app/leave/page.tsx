"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { CalendarOff, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, PageSkeleton, PageTabs, Stat, StatGrid } from "@/components/page";
import { Approvals } from "@/components/leave/approvals";
import { MyRequests } from "@/components/leave/my-requests";
import { RequestDialog } from "@/components/leave/request-dialog";
import { TeamTimeline } from "@/components/leave/team-timeline";
import { daysText, type Approval, type Balance, type LeaveRequest } from "@/components/leave/types";
import { LoadError } from "@/components/people-settings/parts";
import { useRegion } from "@/components/region";
import { usePaged } from "@/components/paged";
import { useApi } from "@/components/use-api";

type Tab = "mine" | "approvals" | "team";

function Screen() {
  const { data: session } = useSession();
  const params = useSearchParams();
  const { number } = useRegion();
  const me = session?.user?.id ?? null;
  const role = session?.user?.role ?? "";
  const manager = ["ADMIN", "HR", "PM"].includes(role);
  const asked = params.get("tab");
  const [tab, setTab] = React.useState<Tab>(asked === "approvals" || asked === "team" ? asked : "mine");
  const [requesting, setRequesting] = React.useState(false);
  const wantsNew = params.get("new");
  React.useEffect(() => { if (wantsNew) setRequesting(true); }, [wantsNew]);

  const balances = useApi<Balance[]>(me ? "/api/leave/balance" : null);
  const mine = `/api/leave/requests?userId=${me}`;
  const requests = usePaged<LeaveRequest>(me ? mine : null);
  const approvals = usePaged<Approval, { total: number }>(manager ? "/api/leave/approvals" : null);
  const failed = balances.error ?? requests.error;
  const changed = () => { balances.reload(); requests.reload(); if (manager) approvals.reload(); };

  if (failed) return <LoadError title="Couldn’t load your time off" message={failed.message} retry={changed} />;
  if (!balances.data || !requests.page) return <PageSkeleton />;
  const shown: Tab = tab === "approvals" && !manager ? "mine" : tab;

  return (
    <div className="space-y-6">
      <PageHeader title="Time off" description="What you have left, what you’ve asked for and who is away." actions={<Button onClick={() => setRequesting(true)}><Plus /> Request time off</Button>} />
      {balances.data.length === 0 ? (
        <div className="surface"><EmptyState icon={CalendarOff} title="No paid leave is set up for you" description={role === "ADMIN" || role === "HR" ? "Add leave policies under Organization, Leave policies." : "Ask HR to add leave for your country."} /></div>
      ) : (
        <StatGrid>
          {balances.data.map(b => (
            <Stat key={b.id} label={b.name} value={number(b.available)} tone={b.available < 0 ? "danger" : "default"} progress={b.total > 0 ? (b.used / b.total) * 100 : undefined}
              hint={b.available < 0 ? `Used ${number(b.used)} of ${number(b.total)}` : `left of ${daysText(b.total, number)}${b.pending ? `, ${number(b.pending)} waiting for approval` : ""}`} />
          ))}
        </StatGrid>
      )}
      <PageTabs<Tab>
        value={shown} onChange={setTab}
        tabs={[{ value: "mine", label: "My requests" }, ...(manager ? [{ value: "approvals" as const, label: "Approvals", count: approvals.page?.total }] : []), { value: "team", label: "Who’s away" }]}
      />
      {shown === "mine" && <MyRequests list={requests} url={mine} onNew={() => setRequesting(true)} onChanged={changed} />}
      {shown === "approvals" && (approvals.error ? <LoadError title="Couldn’t load requests to decide" message={approvals.error.message} retry={approvals.reload} /> : approvals.page ? <Approvals list={approvals} onChanged={changed} /> : <PageSkeleton />)}
      {shown === "team" && <TeamTimeline userId={me ?? ""} canSeeEveryone={role === "ADMIN" || role === "HR"} />}
      {requesting && <RequestDialog balances={balances.data} onClose={() => setRequesting(false)} onSaved={() => { setRequesting(false); setTab("mine"); changed(); }} />}
    </div>
  );
}

export default function LeavePage() {
  return <React.Suspense fallback={<PageSkeleton />}><Screen /></React.Suspense>;
}
