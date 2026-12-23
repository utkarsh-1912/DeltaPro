"use client";

import * as React from "react";
import { localNow } from "@/lib/region";
import { cn } from "@/lib/utils";

const PLACES = [
  { city: "São Paulo", zone: "America/Sao_Paulo", from: 540, to: 1080 },
  { city: "Lisbon", zone: "Europe/Lisbon", from: 540, to: 1080 },
  { city: "Nairobi", zone: "Africa/Nairobi", from: 480, to: 1020 },
  { city: "Singapore", zone: "Asia/Singapore", from: 540, to: 1080 },
];
const HALF = 720;
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Working hours in four cities around the visitor's present moment, which sits in the middle. */
export function WorldStrip() {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="surface relative p-5 sm:p-7">
      <ul className="space-y-4">
        {PLACES.map(p => {
          const minute = now ? localNow(p.zone, now).minute : null;
          const open = minute !== null && minute >= p.from && minute < p.to;
          return (
            <li key={p.city} className="grid grid-cols-[92px_1fr] items-center gap-4 sm:grid-cols-[130px_1fr]">
              <div>
                <p className="text-[13.5px] font-medium">{p.city}</p>
                <p className={cn("font-mono text-[12px]", open ? "text-success" : "text-muted-foreground")}>{minute === null ? "--:--" : `${clock(minute)} ${open ? "open" : "closed"}`}</p>
              </div>
              <div className="relative h-7 overflow-hidden rounded-md bg-muted">
                {minute !== null && [-1440, 0, 1440].map(o => {
                  const left = ((p.from + o - minute + HALF) / 1440) * 100;
                  return <span key={o} className={cn("absolute inset-y-0 rounded-md", open ? "bg-[linear-gradient(90deg,hsl(var(--primary)),hsl(var(--beam)))]" : "bg-muted-foreground/30")} style={{ left: `${left}%`, width: `${((p.to - p.from) / 1440) * 100}%` }} />;
                })}
                <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-foreground" />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-5 text-[12.5px] text-muted-foreground">The line is now, twelve hours either side. Bars are working hours in each place.</p>
    </div>
  );
}
