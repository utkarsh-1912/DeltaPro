"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/page";
import { useRegion } from "@/components/region";
import { localNow } from "@/lib/region";
import { cn } from "@/lib/utils";
import { overlap, usualHours, type Span } from "./overlap";
import { displayName, type Person } from "./types";

/** Working hours of the viewer and the people they picked, over one day on the viewer's clock. */
export function OverlapStrip({ viewer, people, now, onRemove }: { viewer: Person; people: Person[]; now: Date; onRemove?: (id: string) => void }) {
  const { moment } = useRegion();
  const [chosen, setDay] = React.useState("");
  const day = chosen || localNow(viewer.timezone, now).day;
  const rows = [viewer, ...people.filter(p => p.id !== viewer.id)];
  const key = rows.map(p => `${p.id}:${p.timezone}:${p.workDays}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const o = React.useMemo(() => overlap(rows.map(p => ({ id: p.id, timezone: p.timezone, workDays: p.workDays, ...usualHours(p) })), day, viewer.timezone), [key, day, viewer.timezone]);
  const total = o.to - o.from;
  const at = (t: number) => `${((t - o.from) / total) * 100}%`;
  const clock = (t: number, tz = viewer.timezone) => moment(new Date(t), "time", tz);
  const list = (s: Span[], tz?: string) => s.map(x => `${clock(x.from, tz)} to ${clock(x.to, tz)}`).join(", ");
  const showNow = now.getTime() >= o.from && now.getTime() < o.to;
  const hours = Math.floor(o.sharedMinutes / 60), minutes = o.sharedMinutes % 60;

  return (
    <Panel
      title="Shared hours"
      description={o.sharedMinutes ? `${hours ? `${hours}h ` : ""}${minutes ? `${minutes}m ` : ""}together: ${list(o.shared)}, your time.` : "No shared working hours on this day."}
      actions={<Input type="date" aria-label="Day to compare" className="w-auto" value={day} onChange={e => setDay(e.target.value)} />}
    >
      <ul className="space-y-3 p-4">
        {rows.map((p, i) => {
          const mine = o.people[i].spans;
          return (
            <li key={p.id} className="grid gap-1.5 sm:grid-cols-[180px_1fr] sm:items-center sm:gap-4">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium">{i === 0 ? "You" : displayName(p)}</p>
                  <p className="truncate text-[12px] text-muted-foreground">{mine.length ? list(mine, p.timezone) : "Not working"}</p>
                </div>
                {i > 0 && onRemove && <Button variant="ghost" size="icon" aria-label={`Remove ${displayName(p)} from the comparison`} onClick={() => onRemove(p.id)}><X /></Button>}
              </div>
              <div aria-hidden className="relative h-6 overflow-hidden rounded-md bg-muted">
                {mine.map(s => <span key={s.from} className="absolute inset-y-0 bg-primary/35" style={{ left: at(s.from), width: `${((s.to - s.from) / total) * 100}%` }} />)}
                {o.shared.map(s => <span key={s.from} className="absolute inset-y-0 bg-primary" style={{ left: at(s.from), width: `${((s.to - s.from) / total) * 100}%` }} />)}
                {showNow && <span className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: at(now.getTime()) }} />}
              </div>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="grid px-4 sm:grid-cols-[180px_1fr] sm:gap-4">
        <span className="hidden sm:block" />
        <div className="relative h-5 text-[11px] tabular-nums text-muted-foreground">
          {[0, 0.25, 0.5, 0.75, 1].map(f => <span key={f} className={cn("absolute", f === 1 ? "right-0" : f > 0 && "-translate-x-1/2")} style={f === 1 ? undefined : { left: `${f * 100}%` }}>{clock(o.from + total * f)}</span>)}
        </div>
      </div>
      <p className="px-4 pb-4 pt-2 text-[12px] text-muted-foreground">Assumes everyone starts at {moment("2027-01-01T09:00:00Z", "time", "UTC")} on their own clock. Holidays, leave and shifts aren’t counted.</p>
    </Panel>
  );
}
