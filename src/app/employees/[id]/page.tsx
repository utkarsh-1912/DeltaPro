"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowRight, FileText, Mail, Phone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Callout, DescriptionList, EmptyState, PageHeader, PageSkeleton, Panel, PersonAvatar, Skeleton, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { UpgradeNotice, useApi } from "@/components/use-api";
import { LocalTime, useNow } from "@/components/people/local-time";
import { OverlapStrip } from "@/components/people/overlap-strip";
import { PersonActions } from "@/components/people/person-actions";
import { displayName, roleLabel, statusLabel, statusOf, workerLabel, type PersonDetail } from "@/components/people/types";

type Balance = { id: string; type: string; name: string; total: number; used: number; available: number };
type Leave = { id: string; typeName: string; startDate: string; endDate: string; duration: number; status: string };
type Doc = { id: string; title: string; category: string; createdAt: string };

const DOCUMENT_KIND: Record<string, string> = { POLICY: "Policy", CONTRACT: "Contract", ID_PROOF: "Proof of identity", CERTIFICATE: "Certificate", RECEIPT: "Receipt", PAYSLIP: "Payslip", OTHER: "Other" };
const Failed = ({ message, retry }: { message: string; retry: () => void }) => <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px] text-destructive">{message}<Button size="sm" variant="outline" onClick={retry}>Try again</Button></div>;

function TimeOff({ userId, self }: { userId: string; self: boolean }) {
  const { range, number } = useRegion();
  const balances = useApi<Balance[]>(`/api/leave/balance?userId=${userId}`);
  const requests = useApi<{ items: Leave[] }>(`/api/leave/requests?userId=${userId}&current=1&limit=5`);
  const failed = balances.error ?? requests.error;
  const recent = requests.data?.items ?? [];
  return (
    <Panel title="Time off" actions={self ? <Button asChild size="sm" variant="outline"><Link href="/leave">Request leave</Link></Button> : undefined}>
      {failed ? <Failed message={failed.message} retry={() => { balances.reload(); requests.reload(); }} /> : !balances.data || !requests.data ? <div className="p-4"><Skeleton className="h-24" /></div> : (
        <>
          {balances.data.length > 0 && <DescriptionList items={balances.data.map(b => ({ label: b.name, value: `${number(b.available)} of ${number(b.total)} days left` }))} />}
          {recent.length > 0 ? (
            <ul className="divide-y border-t">
              {recent.map(r => <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"><span className="min-w-0"><span className="block">{range(r.startDate, r.endDate)}</span><span className="block text-[12px] text-muted-foreground">{r.typeName}, {number(r.duration)} {r.duration === 1 ? "day" : "days"}</span></span><StatusPill status={r.status} /></li>)}
            </ul>
          ) : <p className="border-t px-4 py-3 text-[13px] text-muted-foreground">No leave booked or taken.</p>}
        </>
      )}
    </Panel>
  );
}

function Documents({ userId }: { userId: string }) {
  const { moment } = useRegion();
  const docs = useApi<Doc[]>(`/api/documents?scope=personal&userId=${userId}`);
  return (
    <Panel title="Documents">
      {docs.error ? <Failed message={docs.error.message} retry={docs.reload} /> : !docs.data ? <div className="p-4"><Skeleton className="h-16" /></div> : docs.data.length === 0 ? <p className="px-4 py-3 text-[13px] text-muted-foreground">No personal documents.</p> : (
        <ul className="divide-y">
          {docs.data.map(d => (
            <li key={d.id}><a href={`/api/documents/${d.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-muted/50"><FileText aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="block truncate font-medium">{d.title}</span><span className="block text-[12px] text-muted-foreground">{DOCUMENT_KIND[d.category] ?? "Other"}, added {moment(d.createdAt, "date")}</span></span></a></li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { country, day, weekdays, moment } = useRegion();
  const now = useNow();
  const me = session?.user?.id;
  const self = me === id;
  const person = useApi<PersonDetail>(`/api/employees/${id}`);
  const viewer = useApi<PersonDetail>(me && !self ? `/api/employees/${me}` : null);

  if (person.loading && person.data?.id !== id) return <PageSkeleton />;
  if (person.error?.status === 402) return <UpgradeNotice error={person.error} isAdmin={session?.user?.role === "ADMIN"} />;
  const p = person.data;
  if (!p) {
    return (
      <div className="space-y-6">
        <PageHeader title="Person" />
        <div className="surface"><EmptyState icon={UserRound} title={person.error?.status === 404 ? "This person isn’t in the directory" : "Couldn’t load this person"} description={person.error?.status === 404 ? "They may have left, or the link may be wrong." : person.error?.message} action={<Button asChild variant="outline"><Link href="/employees">Back to the directory</Link></Button>} /></div>
      </div>
    );
  }
  const name = displayName(p);
  const names = weekdays("short");
  const works = [...p.workDays].sort().map(d => names[d]).join(", ");
  const status = statusOf(p);
  const viewerTimezone = (self ? p : viewer.data)?.timezone ?? p.timezone;

  return (
    <div className="space-y-6">
      <PageHeader title={name} actions={<PersonActions person={p} onChanged={person.reload} />} />
      <section className="surface flex flex-wrap items-start gap-x-8 gap-y-4 p-4" aria-label="Summary">
        <div className="flex min-w-0 items-center gap-3">
          <PersonAvatar name={name} image={p.image} size="lg" />
          <div className="min-w-0">
            <p className="text-[14px] font-medium">{p.profile?.designation || "No job title"}</p>
            <p className="text-[13px] text-muted-foreground">{p.manager ? <>Reports to <Link href={`/employees/${p.manager.id}`} className="text-foreground hover:underline">{displayName(p.manager)}</Link></> : "No manager"}</p>
          </div>
        </div>
        <div className="text-[13px]">
          <p className="font-medium">{p.profile?.location ? `${p.profile.location.name}, ${country(p.country)}` : country(p.country)}</p>
          <p className="text-muted-foreground"><LocalTime timezone={p.timezone} viewerTimezone={viewerTimezone} now={now} /> there now</p>
        </div>
        <div className="min-w-0 space-y-0.5 text-[13px]">
          <a href={`mailto:${p.email}`} className="flex items-center gap-1.5 hover:underline"><Mail aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{p.email}</span></a>
          {p.profile?.phoneNumber && <a href={`tel:${p.profile.phoneNumber.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1.5 hover:underline"><Phone aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />{p.profile.phoneNumber}</a>}
        </div>
        <StatusPill status={status} label={statusLabel(status)} className="sm:ml-auto" />
      </section>
      {p.erasedAt && <Callout title="Personal data erased">Erased on {moment(p.erasedAt, "date")}. Only the records your company must keep are left.</Callout>}
      {viewer.data && p.isActive && <OverlapStrip viewer={viewer.data} people={[p]} now={now} />}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Panel title="Work">
            <DescriptionList
              items={[
                { label: "Department", value: p.profile?.department || "None" },
                { label: "Works as", value: workerLabel(p.profile?.workerType) },
                { label: "Access", value: roleLabel(p.role) },
                { label: "Employee ID", value: p.profile?.employeeId ?? "None" },
                { label: "Working days", value: works },
                { label: "Timezone", value: p.timezone.replace(/_/g, " ") },
                ...(p.can.seePrivate ? [
                  { label: "Started", value: p.dateOfJoining ? day(p.dateOfJoining) : "Not recorded" },
                  { label: "Emergency contact", value: p.emergencyContact || "Not recorded" },
                ] : []),
              ]}
            />
          </Panel>
          {p.subordinates.length > 0 && (
            <Panel title={`Direct reports (${p.subordinates.length})`}>
              <ul className="divide-y">{p.subordinates.map(s => <li key={s.id}><Link href={`/employees/${s.id}`} className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] hover:bg-muted/50"><PersonAvatar name={displayName(s)} image={s.image} size="sm" />{displayName(s)}</Link></li>)}</ul>
            </Panel>
          )}
        </div>
        {(p.can.seePrivate || p.can.seePay) && (
          <div className="space-y-6">
            {p.can.seePay && (
              <Link href="/payroll" className="surface flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50">
                <span><span className="section-title block">Pay</span><span className="text-[12.5px] text-muted-foreground">{self ? "Your payslips and pay details" : "Salaries and payslips are in Payroll"}</span></span><ArrowRight aria-hidden className="h-4 w-4 text-muted-foreground" />
              </Link>
            )}
            {p.can.seePrivate && <TimeOff userId={p.id} self={self} />}
            {p.can.seePrivate && <Documents userId={p.id} />}
          </div>
        )}
      </div>
    </div>
  );
}
