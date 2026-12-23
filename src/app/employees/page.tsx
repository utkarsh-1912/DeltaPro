"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, PageHeader, PageSkeleton, PersonAvatar, StatusPill, Toolbar } from "@/components/page";
import { useRegion } from "@/components/region";
import { DownloadCsv, ShowMore, usePaged, useSettled } from "@/components/paged";
import { UpgradeNotice, useApi } from "@/components/use-api";
import { LocalTime, useNow } from "@/components/people/local-time";
import { OverlapStrip } from "@/components/people/overlap-strip";
import { PersonActions } from "@/components/people/person-actions";
import { PersonDialog } from "@/components/people/person-dialog";
import { NO_DEPARTMENT, WORKER_TYPES, displayName, statusLabel, statusOf, workerLabel, type DirectoryFilters, type Person } from "@/components/people/types";

const ALL = "all";
const MAX_COMPARED = 6;

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-auto min-w-[130px] max-w-[200px]"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={ALL}>{label}: all</SelectItem>{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export default function DirectoryPage() {
  const { data: session } = useSession();
  const { country, region, today } = useRegion();
  const now = useNow();
  const manages = session?.user?.role === "ADMIN" || session?.user?.role === "HR";
  const [q, setQ] = React.useState("");
  const [f, setF] = React.useState({ department: ALL, country: ALL, workerType: ALL, status: ALL });
  const [compared, setCompared] = React.useState<Person[]>([]);
  const [adding, setAdding] = React.useState(false);
  const words = useSettled(q.trim());
  const query = new URLSearchParams([...(words ? [["q", words]] : []), ...Object.entries(f).filter(([, v]) => v !== ALL)]).toString();
  const url = `/api/employees?${query}`;
  const people = usePaged<Person, { total: number }>(url);
  const filters = useApi<DirectoryFilters>("/api/employees/filters");
  const myId = session?.user?.id;
  const { data: me } = useApi<Person>(myId ? `/api/employees/${myId}` : null);

  if (!people.page && !people.error) return <PageSkeleton />;
  if (people.error?.status === 402) return <UpgradeNotice error={people.error} isAdmin={session?.user?.role === "ADMIN"} />;

  const rows = people.items;
  const viewerTimezone = me?.timezone ?? region.timezone;
  const matching = people.page?.total ?? 0, everyone = filters.data?.total ?? matching;
  const filtered = query !== "";
  const clear = () => { setQ(""); setF({ department: ALL, country: ALL, workerType: ALL, status: ALL }); };
  const reload = () => { people.reload(); filters.reload(); };
  // The people themselves are kept, so a choice survives a filter that hides them.
  const toggle = (p: Person) => setCompared(c => (c.some(x => x.id === p.id) ? c.filter(x => x.id !== p.id) : [...c, p]));
  const picked = compared.map(c => rows.find(p => p.id === c.id) ?? c);
  const isPicked = (p: Person) => compared.some(c => c.id === p.id);
  const full = picked.length >= MAX_COMPARED;

  const place = (p: Person) => (p.profile?.location ? `${p.profile.location.name}, ${country(p.country)}` : country(p.country));
  const compare = (p: Person) => me && p.id !== me.id && p.isActive && (
    <Checkbox checked={isPicked(p)} disabled={full && !isPicked(p)} onCheckedChange={() => toggle(p)} aria-label={`Compare hours with ${displayName(p)}`} />
  );
  const csvRow = (p: Person) => ({
    name: p.name, email: p.email, employeeId: p.profile?.employeeId, title: p.profile?.designation, department: p.profile?.department, type: workerLabel(p.profile?.workerType),
    location: p.profile?.location?.name, country: p.country, timezone: p.timezone, manager: p.manager && displayName(p.manager), status: statusLabel(statusOf(p)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Directory"
        description="Who works here, where they are, and what time it is for them."
        actions={<><DownloadCsv url={url} filename={`directory-${today()}.csv`} row={csvRow} disabled={!rows.length} />{manages && <Button onClick={() => setAdding(true)}><Plus /> Add person</Button>}</>}
      />
      {me && picked.length > 0 && <OverlapStrip viewer={me} people={picked} now={now} onRemove={id => setCompared(c => c.filter(x => x.id !== id))} />}
      <div className="surface">
        <Toolbar actions={<span className="text-[12.5px] text-muted-foreground" aria-live="polite">{filtered ? `${matching} of ${everyone}` : `${matching} ${matching === 1 ? "person" : "people"}`}</span>}>
          <div className="relative w-full sm:w-64">
            <Search aria-hidden className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search people" placeholder="Name, title, place or ID" className="pl-8" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <Filter label="Department" value={f.department} onChange={v => setF({ ...f, department: v })} options={(filters.data?.departments ?? []).map(d => ({ value: d, label: d === NO_DEPARTMENT ? "No department" : d }))} />
          <Filter label="Country" value={f.country} onChange={v => setF({ ...f, country: v })} options={(filters.data?.countries ?? []).map(c => ({ value: c, label: country(c) })).sort((a, b) => a.label.localeCompare(b.label))} />
          <Filter label="Works as" value={f.workerType} onChange={v => setF({ ...f, workerType: v })} options={WORKER_TYPES} />
          <Filter label="Status" value={f.status} onChange={v => setF({ ...f, status: v })} options={(filters.data?.statuses ?? []).map(s => ({ value: s, label: statusLabel(s) }))} />
        </Toolbar>
        {rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={people.error ? "Couldn’t load the directory" : filtered ? "Nobody matches" : "Nobody here yet"}
            description={people.error?.message ?? (filtered ? "Try fewer words or clear the filters." : "People appear here once they are added.")}
            action={people.error ? <Button variant="outline" onClick={reload}>Try again</Button> : filtered ? <Button variant="outline" onClick={clear}>Clear filters</Button> : undefined}
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[13px]">
                <thead className="border-b bg-muted/40">
                  <tr><th className="table-head w-10"><span className="sr-only">Compare hours</span></th><th className="table-head">Person</th><th className="table-head">Department</th><th className="table-head">Place</th><th className="table-head">Their time</th><th className="table-head">Reports to</th><th className="table-head">Status</th><th className="table-head"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {rows.map(p => (
                    <tr key={p.id} className="table-row">
                      <td className="table-cell">{compare(p)}</td>
                      <td className="table-cell">
                        <Link href={`/employees/${p.id}`} className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <PersonAvatar name={displayName(p)} image={p.image} size="sm" />
                          <span className="min-w-0"><span className="block font-medium hover:underline">{displayName(p)}</span><span className="block text-[12px] text-muted-foreground">{p.profile?.designation || p.email}</span></span>
                        </Link>
                      </td>
                      <td className="table-cell">{p.profile?.department || <span className="text-muted-foreground">None</span>}{p.profile && p.profile.workerType !== "EMPLOYEE" && <span className="block text-[12px] text-muted-foreground">{workerLabel(p.profile.workerType)}</span>}</td>
                      <td className="table-cell">{place(p)}</td>
                      <td className="table-cell"><LocalTime timezone={p.timezone} viewerTimezone={viewerTimezone} now={now} /></td>
                      <td className="table-cell">{p.manager ? <Link href={`/employees/${p.manager.id}`} className="hover:underline">{displayName(p.manager)}</Link> : <span className="text-muted-foreground">Nobody</span>}</td>
                      <td className="table-cell"><StatusPill status={statusOf(p)} label={statusLabel(statusOf(p))} /></td>
                      <td className="table-cell text-right"><PersonActions person={p} onChanged={reload} showProfileLink /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y md:hidden">
              {rows.map(p => (
                <li key={p.id} className="flex items-start gap-3 px-4 py-3">
                  <PersonAvatar name={displayName(p)} image={p.image} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/employees/${p.id}`} className="block truncate text-[14px] font-medium">{displayName(p)}</Link>
                    <p className="truncate text-[12.5px] text-muted-foreground">{[p.profile?.designation, p.profile?.department].filter(Boolean).join(", ") || p.email}</p>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">{place(p)} · <LocalTime timezone={p.timezone} viewerTimezone={viewerTimezone} now={now} /></p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {statusOf(p) !== "ACTIVE" && <StatusPill status={statusOf(p)} label={statusLabel(statusOf(p))} />}
                      {p.profile && p.profile.workerType !== "EMPLOYEE" && <span className="text-[12px] text-muted-foreground">{workerLabel(p.profile.workerType)}</span>}
                      {me && p.id !== me.id && p.isActive && <label className="flex items-center gap-2 text-[12.5px]">{compare(p)} Compare hours</label>}
                    </div>
                  </div>
                  <PersonActions person={p} onChanged={reload} showProfileLink />
                </li>
              ))}
            </ul>
            <ShowMore list={people} label="Show more people" />
          </>
        )}
      </div>
      {full && <p className="text-[12.5px] text-muted-foreground">You can compare up to {MAX_COMPARED} people at once.</p>}
      {adding && <PersonDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </div>
  );
}
