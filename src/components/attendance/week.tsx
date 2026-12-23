"use client";

import * as React from "react";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, Skeleton } from "@/components/page";
import { useRegion } from "@/components/region";
import { hoursText, type CorrectionType, type DayException, type Week, type WeekDay } from "./types";

const EXCEPTION: Record<DayException, string> = {
  MISSED: "No clock-in",
  LATE: "Started late",
  SHORT: "Fewer hours than scheduled",
  EXTRA: "Worked on a day off",
  AUTO_CLOSED: "Clocked out automatically, check the end time",
};
const FIX: Partial<Record<DayException, CorrectionType>> = { MISSED: "FULL_DAY", LATE: "CLOCK_IN", SHORT: "CLOCK_OUT", AUTO_CLOSED: "CLOCK_OUT" };
const OFF = { LEAVE: "On leave", AWAY: "Away", HOLIDAY: "Public holiday", DAY_OFF: "Day off" } as const;

const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Worked hours beside scheduled hours for one week. `onFix` is only given for the viewer's own week. */
export function WeekPanel({ week, title, loading, onDay, onFix, actions }: { week: Week; title: string; loading: boolean; onDay: (day: string) => void; onFix?: (d: WeekDay, type: CorrectionType) => void; actions?: React.ReactNode }) {
  const { day, range, moment } = useRegion();
  const first = week.days[0].day, last = week.days[6].day;
  const longest = Math.max(1, ...week.days.map(d => Math.max(d.workedMinutes, d.scheduledMinutes)));
  const flagged = week.days.filter(d => d.exceptions.length).length;
  const time = (v: string) => moment(v, "time", week.timezone);
  return (
    <Panel
      title={title}
      description={`${range(first, last)}. ${hoursText(week.workedMinutes)} worked of ${hoursText(week.scheduledMinutes)} scheduled${flagged ? `, ${flagged} ${flagged === 1 ? "day needs" : "days need"} a look` : ""}.`}
      actions={
        <>
          {actions}
          <Button variant="outline" size="icon" aria-label="Previous week" disabled={loading} onClick={() => onDay(shiftDay(first, -7))}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Next week" disabled={loading || last >= week.today} onClick={() => onDay(shiftDay(first, 7))}><ChevronRight /></Button>
        </>
      }
    >
      <ul className="divide-y" aria-busy={loading}>
        {week.days.map(d => {
          const fix = onFix && d.exceptions.map(e => FIX[e]).find(Boolean);
          return (
            <li key={d.day} className="grid gap-x-5 gap-y-1.5 px-4 py-3 text-[13px] sm:grid-cols-[120px_minmax(0,1fr)_170px] sm:items-center" aria-current={d.day === week.today ? "date" : undefined}>
              <div className="flex items-baseline justify-between gap-2 sm:block">
                <p className="font-medium">{day(d.day, "weekday")}</p>
                <p className="text-[12px] text-muted-foreground">{d.day === week.today ? "Today" : d.off ? OFF[d.off] : d.shift?.name}</p>
              </div>
              <div className="min-w-0">
                {(d.workedMinutes > 0 || d.scheduledMinutes > 0) && (
                  <div aria-hidden className="relative h-2.5 overflow-hidden rounded bg-muted">
                    <span className="absolute inset-y-0 left-0 rounded bg-primary/25" style={{ width: `${(d.scheduledMinutes / longest) * 100}%` }} />
                    <span className="absolute inset-y-0.5 left-0 rounded bg-primary" style={{ width: `${(d.workedMinutes / longest) * 100}%` }} />
                  </div>
                )}
                <p className="mt-1 text-[12px] text-muted-foreground">
                  {d.sessions.length ? d.sessions.map(s => `${time(s.loginTime)} to ${s.logoutTime ? time(s.logoutTime) : "now"}${s.isWfh ? " (remote)" : ""}`).join(", ") : d.shift ? `Shift ${time(d.shift.start)} to ${time(d.shift.end)}` : ""}
                </p>
                {d.exceptions.length > 0 && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-warning">
                    <AlertTriangle aria-hidden className="h-3.5 w-3.5" />{d.exceptions.map(e => EXCEPTION[e]).join(". ")}
                    {fix && <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onFix?.(d, fix)}>Ask for a correction<span className="sr-only"> for {day(d.day, "weekday")}</span></Button>}
                  </p>
                )}
              </div>
              <p className="tabular-nums sm:text-right"><span className="font-medium">{hoursText(d.workedMinutes)}</span><span className="text-muted-foreground"> of {hoursText(d.scheduledMinutes)}</span></p>
            </li>
          );
        })}
      </ul>
      <p className="border-t px-4 py-2.5 text-[12px] text-muted-foreground">Times are in {week.timezone.replace(/_/g, " ")}. The pale bar is scheduled, the solid bar is worked.</p>
    </Panel>
  );
}

export const WeekSkeleton = () => <div className="surface p-4"><Skeleton className="h-80" /></div>;
