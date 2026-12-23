"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, PersonAvatar, Segmented, Skeleton, Toolbar } from "@/components/page";
import { LoadError } from "@/components/people-settings/parts";
import { useRegion } from "@/components/region";
import { useApi } from "@/components/use-api";
import { cn } from "@/lib/utils";
import type { TeamMonth } from "./types";

const monthAfter = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
};

/** Approved is a solid bar and pending a dashed outline, so the difference doesn't rest on colour. */
const bar = (status: "PENDING" | "APPROVED", first: boolean, last: boolean) =>
  cn("block h-5", first && "ml-0.5 rounded-l-md", last && "mr-0.5 rounded-r-md", status === "APPROVED" ? "bg-primary" : cn("border-y-2 border-dashed border-primary", first && "border-l-2", last && "border-r-2"));

function Row({ person, days, today, me }: { person: TeamMonth["people"][number]; days: string[]; today: string; me: boolean }) {
  const { range } = useRegion();
  const off = new Set(person.off);
  const holidays = new Map(person.holidays.map(h => [h.date, h.name]));
  const summary = person.absences.map(a => `${range(a.startDate, a.endDate)}, ${a.isHalfDay ? "half day, " : ""}${a.status === "APPROVED" ? "approved" : "waiting for approval"}`).join("; ");
  return (
    <tr>
      <th scope="row" className="sticky left-0 z-10 w-32 min-w-32 max-w-32 border-b border-r bg-card px-3 text-left font-normal sm:w-48 sm:min-w-48 sm:max-w-48">
        <span className="flex items-center gap-2">
          <PersonAvatar name={person.name} image={person.image} size="xs" className="hidden sm:flex" />
          <span className="truncate text-[12.5px]">{person.name}{me && <span className="text-muted-foreground"> (you)</span>}</span>
        </span>
        <span className="sr-only">{summary ? `Away ${summary}` : "No time off this month"}</span>
      </th>
      {days.map(d => {
        const a = person.absences.find(x => x.startDate <= d && d <= x.endDate);
        const holiday = holidays.get(d);
        const title = [a && `${range(a.startDate, a.endDate)}${a.isHalfDay ? ", half day" : ""}, ${a.status === "APPROVED" ? "approved" : "waiting for approval"}`, holiday].filter(Boolean).join(" · ");
        return (
          <td key={d} aria-hidden title={title || undefined} className={cn("h-9 min-w-7 border-b p-0 text-center align-middle", off.has(d) && "bg-muted", d === today && "border-x border-x-primary/50")}>
            {a ? <span className={cn(bar(a.status, a.startDate === d, a.endDate === d), a.isHalfDay && "mr-auto w-1/2")} /> : holiday ? <span className="text-[11px] font-medium text-muted-foreground">H</span> : null}
          </td>
        );
      })}
    </tr>
  );
}

const Key = ({ children, label }: { children: React.ReactNode; label: string }) => <span className="flex items-center gap-1.5"><span aria-hidden className="flex h-5 w-7 items-center justify-center">{children}</span>{label}</span>;

export function TeamTimeline({ userId, canSeeEveryone }: { userId: string; canSeeEveryone: boolean }) {
  const { day, number, today: todayIn, weekdays } = useRegion();
  const today = todayIn();
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [scope, setScope] = React.useState<"team" | "everyone">("team");
  const [q, setQ] = React.useState("");
  const view = useApi<TeamMonth>(`/api/leave/team?month=${month}&scope=${scope}`);
  const box = React.useRef<HTMLDivElement>(null);
  const days = daysIn(month);
  const letters = weekdays("narrow");
  const loaded = view.data?.month === month;

  // On a phone only a week or two fits, so start at today.
  React.useEffect(() => {
    const el = box.current;
    if (!loaded || !el) return;
    const now = el.querySelector<HTMLElement>("[data-today]");
    const names = el.querySelector<HTMLElement>("thead th");
    el.scrollLeft = now && names ? now.offsetLeft - names.offsetWidth - 28 : 0;
  }, [loaded, month, scope]);

  if (view.error) return <LoadError title="Couldn’t load the team calendar" message={view.error.message} retry={view.reload} />;
  const people = (view.data?.people ?? []).filter(p => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="surface overflow-hidden" aria-label="Team calendar">
      <Toolbar>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth(monthAfter(month, -1))}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth(monthAfter(month, 1))}><ChevronRight /></Button>
          <h2 aria-live="polite" className="px-2 text-[14px] font-semibold">{day(month, "month")}</h2>
          {month !== today.slice(0, 7) && <Button variant="ghost" onClick={() => setMonth(today.slice(0, 7))}>This month</Button>}
        </div>
        {canSeeEveryone && <Segmented value={scope} onChange={setScope} options={[{ value: "team", label: "My team" }, { value: "everyone", label: "Everyone" }]} />}
        {(view.data?.people.length ?? 0) > 8 && <Input aria-label="Find a person" placeholder="Find a person" className="w-40" value={q} onChange={e => setQ(e.target.value)} />}
      </Toolbar>
      {!view.data || !loaded ? <Skeleton className="m-4 h-48" /> : people.length === 0 ? <EmptyState icon={Users} title="Nobody by that name" /> : (
        <div ref={box} tabIndex={0} role="region" aria-label={`Time off in ${day(month, "month")}. Scroll sideways for more days.`} className="relative overflow-x-auto">
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-10 border-b border-r bg-card px-3 text-left text-[11.5px] font-medium text-muted-foreground">Person</th>
                {days.map(d => (
                  <th key={d} scope="col" data-today={d === today || undefined} aria-current={d === today ? "date" : undefined} className={cn("h-10 min-w-7 border-b text-center text-[11px] font-normal leading-tight text-muted-foreground", d === today && "font-semibold text-primary")}>
                    <span aria-hidden className="block">{letters[new Date(`${d}T00:00:00Z`).getUTCDay()]}</span><span className="block tabular-nums">{number(Number(d.slice(8)))}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{people.map(p => <Row key={p.id} person={p} days={days} today={today} me={p.id === userId} />)}</tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 px-4 py-3 text-[12px] text-muted-foreground">
        <Key label="Approved"><span className={cn(bar("APPROVED", true, true), "w-full")} /></Key>
        <Key label="Waiting for approval"><span className={cn(bar("PENDING", true, true), "w-full")} /></Key>
        <Key label="Day off"><span className="h-5 w-full rounded border bg-muted" /></Key>
        <Key label="Holiday where they work"><span className="flex h-5 w-full items-center justify-center rounded border bg-muted text-[11px] font-medium">H</span></Key>
      </div>
      {view.data && view.data.notShown > 0 && <p className="px-4 pb-3 text-[12px] text-muted-foreground">Showing the first {number(view.data.people.length)} people by name. {number(view.data.notShown)} more aren’t shown.</p>}
      {view.data?.people.length === 1 && scope === "team" && <p className="px-4 pb-3 text-[12px] text-muted-foreground">Only you are listed because you have no manager, reports or rota team yet.</p>}
    </section>
  );
}
