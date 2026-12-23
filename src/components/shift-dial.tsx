"use client";

import * as React from "react";

export type DialShift = { id: string; name: string; color: string; start: number; length: number; on: number };

const C = 160;
const point = (minute: number, r: number) => {
  const a = (minute / 1440) * 2 * Math.PI - Math.PI / 2;
  return [Math.round((C + r * Math.cos(a)) * 100) / 100, Math.round((C + r * Math.sin(a)) * 100) / 100] as const;
};
const arc = (from: number, length: number, r: number) => {
  const l = Math.min(length, 1439);
  const [x1, y1] = point(from, r), [x2, y2] = point(from + l, r);
  return `M${x1} ${y1}A${r} ${r} 0 ${l > 720 ? 1 : 0} 1 ${x2} ${y2}`;
};
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Puts shifts that overlap on separate rings. */
export function ringsFor(shifts: DialShift[]) {
  const rings: DialShift[][] = [];
  const hits = (a: DialShift, b: DialShift) => [-1440, 0, 1440].some(o => a.start + o < b.start + b.length && b.start < a.start + o + a.length);
  for (const s of shifts) {
    const free = rings.find(r => !r.some(x => hits(s, x)));
    if (free) free.push(s); else rings.push([s]);
  }
  return rings;
}

/** The day as a dial: midnight at the top, one arc per shift, and a hand at the time now. */
export function ShiftDial({ shifts, minute, label, value, className }: { shifts: DialShift[]; minute: number; label: string; value: React.ReactNode; className?: string }) {
  const id = React.useId().replace(/\W/g, "");
  const rings = ringsFor(shifts).slice(0, 4);
  const running = (s: DialShift) => (minute >= s.start && minute < s.start + s.length) || minute + 1440 < s.start + s.length;
  const [hx, hy] = point(minute, 142);
  const summary = `Shifts today: ${shifts.map(s => `${s.name} ${clock(s.start)} to ${clock(s.start + s.length)}${running(s) ? ", running now" : ""}`).join("; ") || "none"}. Time now ${clock(minute)}.`;
  return (
    <div className={className}>
      <div className="relative mx-auto aspect-square w-full max-w-[340px]">
        <svg viewBox="0 0 320 320" role="img" aria-label={summary} className="h-full w-full overflow-visible">
          <defs><filter id={id} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6" /></filter></defs>
          {Array.from({ length: 96 }, (_, i) => {
            const hour = i % 4 === 0;
            const [x1, y1] = point(i * 15, 156), [x2, y2] = point(i * 15, hour ? 148 : 152);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i * 15 <= minute ? "stroke-foreground" : "stroke-border"} strokeOpacity={i * 15 <= minute ? (hour ? 0.75 : 0.3) : 1} strokeWidth={hour ? 1.6 : 1} />;
          })}
          {rings.map((ring, r) => ring.map(s => {
            const radius = 128 - r * 17;
            const live = running(s);
            // A small gap keeps back-to-back shifts apart.
            const d = arc(s.start + 9, s.length - 18, radius);
            return (
              <g key={s.id}>
                {live && <path d={d} fill="none" stroke={s.color} strokeWidth="13" strokeLinecap="round" opacity=".55" filter={`url(#${id})`} />}
                <path d={d} pathLength={1} className="dial-arc" fill="none" stroke={s.color} strokeWidth={live ? 11 : 7} strokeLinecap="round" opacity={live ? 1 : 0.5}><title>{`${s.name} ${clock(s.start)}–${clock(s.start + s.length)}, ${s.on} on`}</title></path>
              </g>
            );
          }))}
          <line x1={point(minute, 60)[0]} y1={point(minute, 60)[1]} x2={hx} y2={hy} className="stroke-foreground" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx={hx} cy={hy} r="4.5" className="fill-foreground" />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center" aria-hidden>
          <span className="font-mono text-[34px] leading-none tracking-[-0.07em]">{value}</span>
          <span className="mt-1.5 text-[12px] text-muted-foreground">{label}</span>
          <span className="mt-2 font-mono text-[12px] text-muted-foreground">{clock(minute)}</span>
        </div>
      </div>
    </div>
  );
}
