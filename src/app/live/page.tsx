"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Home, RadioTower, UserRoundX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Callout, EmptyState, PageHeader, PageSkeleton, PersonAvatar, Segmented } from "@/components/page";
import { ShiftDial } from "@/components/shift-dial";
import { LIVE_LABEL, LiveDot, useLiveFloor, type LivePerson, type LiveState } from "@/components/scheduling/live";
import { cn } from "@/lib/utils";

const ORDER: LiveState[] = ["LATE", "ON", "DUE", "AWAY", "DONE", "OFF"];

function Person({ p }: { p: LivePerson }) {
  return (
    <li className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5", p.state === "LATE" && "bg-warning/10")}>
      <PersonAvatar name={p.name} size="sm" className={cn((p.state === "OFF" || p.state === "DONE") && "opacity-60")} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-medium">{p.name}</p>
        <p className="truncate text-[12px] text-muted-foreground">{p.shift ? `${p.shift.name} ${p.shift.startTime}–${p.shift.endTime}` : "No shift today"}{!p.linked && p.shift ? " · no login, can’t clock in" : ""}</p>
      </div>
      {p.remote && <span title="Working from home"><Home className="h-3.5 w-3.5 text-muted-foreground" /><span className="sr-only">Working from home</span></span>}
      <span className="flex items-center gap-1.5 text-[12px]"><LiveDot state={p.state} />{LIVE_LABEL[p.state]}</span>
    </li>
  );
}

export default function LivePage() {
  const { data: session } = useSession();
  const live = useLiveFloor();
  const [teamId, setTeam] = React.useState<string | null>(null);
  if (live.loading && !live.data) return <PageSkeleton />;
  const teams = live.data?.teams ?? [];
  const team = teams.find(t => t.id === teamId) ?? teams[0];
  const manager = ["ADMIN", "HR", "PM"].includes(session?.user?.role ?? "");
  const people = team ? [...team.people].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name)) : [];
  const count = (s: LiveState) => people.filter(p => p.state === s).length;
  const late = people.filter(p => p.state === "LATE");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live floor"
        description="Who is on, due, late or away right now. Updates every 30 seconds."
        actions={teams.length > 1 ? <Segmented value={team!.id} onChange={setTeam} options={teams.map(t => ({ value: t.id, label: t.name }))} /> : undefined}
      />
      {live.error && live.data && <Callout tone="warn" title="Can’t reach the server">This is the last known picture. Trying again.</Callout>}
      {!team ? (
        <div className="surface"><EmptyState icon={RadioTower} title={live.error ? "Couldn’t load the live floor" : "Nothing live today"} description={live.error?.message ?? "This fills in when a published rota covers today."} action={manager && !live.error ? <Button asChild><Link href="/rota">Open the rota</Link></Button> : undefined} /></div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(320px,400px)_1fr]">
          <section className="surface flex flex-col items-center justify-center p-6" aria-label="Today’s shifts">
            <ShiftDial className="w-full" minute={live.now(team.minute)} label="clocked in" value={count("ON")} shifts={team.shifts.map(s => ({ ...s, on: people.filter(p => p.state === "ON" && p.shift?.id === s.id).length }))} />
            <p className="mt-3 text-[12px] text-muted-foreground">{team.timezone.replace(/_/g, " ")} time</p>
            <ul className="mt-4 w-full space-y-2">
              {team.shifts.map(s => {
                const planned = people.filter(p => p.shift?.id === s.id && p.state !== "AWAY").length;
                return (
                  <li key={s.id} className="flex items-center gap-2.5 text-[13px]">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /><span>{s.name}</span>
                    <span className="font-mono text-[12px] text-muted-foreground">{s.startTime}–{s.endTime}</span>
                    <span className={cn("ml-auto font-mono text-[12px]", planned < s.minTeam ? "text-warning" : "text-muted-foreground")}>{planned} of {s.minTeam} needed</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="surface min-w-0" aria-label="People">
            <div className="flex flex-wrap gap-x-6 gap-y-3 border-b px-5 py-4">
              {(["ON", ...(team.manage ? ["LATE" as const] : []), "DUE", "AWAY"] as LiveState[]).map(s => (
                <div key={s}><p className="font-mono text-[22px] leading-none tracking-tight">{count(s)}</p><p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted-foreground"><LiveDot state={s} />{LIVE_LABEL[s]}</p></div>
              ))}
              {late.length > 0 && <Button asChild size="sm" variant="outline" className="ml-auto self-center"><Link href="/cover?new=1"><UserRoundX /> Find cover</Link></Button>}
            </div>
            <ul className="grid gap-1 p-2 md:grid-cols-2">{people.map(p => <Person key={p.memberId} p={p} />)}</ul>
          </section>
        </div>
      )}
    </div>
  );
}
