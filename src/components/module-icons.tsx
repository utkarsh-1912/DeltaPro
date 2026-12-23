"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * DeltaPro's own module marks: solid geometric shapes on a 48-unit grid, one gradient family per
 * area, each drawn from what the module does. Decorative, so always show a label next to them.
 */

type Paint = { a: string; b: string; c: string };
type Family = { a: [string, string]; b: [string, string]; c: string };

const FAMILY = {
  home: { a: ["#8b5cf6", "#4338ca"], b: ["#f0abfc", "#a855f7"], c: "#f472b6" },
  people: { a: ["#22d3ee", "#2563eb"], b: ["#60a5fa", "#1d4ed8"], c: "#fbbf24" },
  scheduling: { a: ["#fbbf24", "#f2520c"], b: ["#fb7185", "#db2777"], c: "#a21caf" },
  pay: { a: ["#4ade80", "#0d9488"], b: ["#2dd4bf", "#0369a1"], c: "#facc15" },
  work: { a: ["#c084fc", "#6d28d9"], b: ["#f472b6", "#be185d"], c: "#22d3ee" },
  admin: { a: ["#67e8f9", "#155e75"], b: ["#818cf8", "#3730a3"], c: "#f472b6" },
} satisfies Record<string, Family>;

const HEX = "M24 3 42.2 13.5v21L24 45 5.8 34.5v-21z";
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const petals = [0, 90, 180, 270];

const MARKS: Record<string, { family: keyof typeof FAMILY; draw: (p: Paint) => React.ReactNode }> = {
  home: { family: "home", draw: ({ a, b }) => <><path fill={b} d="M24 4 45 21v8L24 12 3 29v-8z" /><path fill={a} d="M9 28.5 24 16.4l15 12.1V41a3 3 0 0 1-3 3h-7V34a5 5 0 0 0-10 0v10h-7a3 3 0 0 1-3-3z" /></> },

  directory: { family: "people", draw: ({ a, b, c }) => <><circle cx="24" cy="13.5" r="9" fill={c} /><path fill={a} d="M22.8 26v18H5.5C5.5 34 12.8 26.6 22.8 26z" /><path fill={b} d="M25.2 26v18h17.3C42.5 34 35.2 26.6 25.2 26z" /></> },
  attendance: { family: "people", draw: ({ a, c }) => <><path {...line} stroke={a} strokeWidth="7" d="M24 7.5a16.5 16.5 0 1 1-14.3 8.25" /><path {...line} stroke={c} strokeWidth="6" d="M24 15v10l7.5 4.5" /></> },
  timeoff: { family: "people", draw: ({ a, b, c }) => <><path fill={c} d="M9 25a15 15 0 0 1 30 0z" /><rect x="4" y="28.5" width="40" height="6" rx="3" fill={a} /><rect x="11" y="38" width="26" height="6" rx="3" fill={b} /></> },
  holidays: { family: "people", draw: ({ a, b, c }) => <>{petals.map(r => <path key={r} fill={r % 180 ? b : a} transform={`rotate(${r} 24 24)`} d="M24 21.5C16 17 16 8.5 24 3c8 5.5 8 14 0 18.5z" />)}{petals.map(r => <circle key={r} cx="24" cy="6.5" r="3.5" fill={c} transform={`rotate(${r + 45} 24 24)`} />)}</> },
  onboarding: { family: "people", draw: ({ a, b }) => <><path fill={b} opacity=".85" d="M23 5h15a6 6 0 0 1 6 6v26a6 6 0 0 1-6 6H23z" /><path fill={a} d="M4 18.5h11V9l17 15-17 15v-9.5H4z" /></> },
  documents: { family: "people", draw: ({ a, b, c }) => <><path fill={b} d="M19 4h17a5 5 0 0 1 5 5v26a5 5 0 0 1-5 5h-1V20L23 9h-9a5 5 0 0 1 5-5z" /><path fill={a} d="M12 12h9v7a5 5 0 0 0 5 5h6v15a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z" /><path fill={c} d="M24 12.5 32 21h-6a2 2 0 0 1-2-2z" /></> },

  rota: { family: "scheduling", draw: ({ a, b, c }) => <><rect x="3" y="5" width="28" height="11" rx="5.5" fill={a} /><rect x="10" y="18.5" width="28" height="11" rx="5.5" fill={b} /><rect x="17" y="32" width="28" height="11" rx="5.5" fill={c} /></> },
  live: { family: "scheduling", draw: ({ a, b, c }) => <><path {...line} stroke={a} strokeWidth="6.5" d="M24 6a18 18 0 0 1 15.6 27" /><path {...line} stroke={b} strokeWidth="6.5" d="M32.5 39.9a18 18 0 0 1-25-9" /><path {...line} stroke={c} strokeWidth="6.5" d="M6.2 21A18 18 0 0 1 13 9.8" /><circle cx="24" cy="24" r="6.5" fill={a} /></> },
  cover: { family: "scheduling", draw: ({ a, b }) => <><circle cx="15" cy="12" r="7" fill={a} /><path fill={a} d="M3 41c0-9 5-17 12-17 3.2 0 6 1.6 8 4.3A20 20 0 0 0 19.5 41z" /><circle cx="34" cy="14" r="7" fill="none" stroke={b} strokeWidth="4" strokeDasharray="6 5" /><path fill={b} d="M31 25h6v6.5h7v6h-7V44h-6v-6.5h-7v-6h7z" /></> },
  weekend: { family: "scheduling", draw: ({ a, b, c }) => <>{[4, 12.5, 21].map(x => <rect key={x} x={x} y="17" width="6" height="14" rx="3" fill={a} />)}<rect x="29.5" y="5" width="6" height="38" rx="3" fill={b} /><rect x="38" y="5" width="6" height="38" rx="3" fill={c} /></> },
  support: { family: "scheduling", draw: ({ a, b }) => <><circle cx="24" cy="24" r="14.5" fill="none" stroke={a} strokeWidth="11" />{petals.map(r => <path key={r} fill="none" stroke={b} strokeWidth="11" transform={`rotate(${r} 24 24)`} d="M30.13 10.86a14.5 14.5 0 0 1 7.01 7.01" />)}</> },
  swaps: { family: "scheduling", draw: ({ a, b }) => { const d = "M4 12h20V4l20 18.5H4z"; return <><path fill={a} d={d} /><path fill={b} d={d} transform="rotate(180 24 24)" /></>; } },
  insights: { family: "scheduling", draw: ({ a, b, c }) => <><path fill={a} d="M4 32l11-6v18H4z" /><path fill={b} d="M18.5 22l11-6v28h-11z" /><path fill={c} d="M33 10l11-6v40H33z" /></> },

  payroll: { family: "pay", draw: ({ a, c }) => <><rect x="3" y="10" width="42" height="28" rx="6" fill={a} /><circle cx="24" cy="24" r="7.5" fill={c} /><path {...line} stroke="#fff" strokeWidth="4" d="M10.5 24h.01M37.5 24h.01" /></> },
  expenses: { family: "pay", draw: ({ a, c }) => <><path fill={a} d="M8 7a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v38l-5.33-4.5L29.33 45 24 40.5 18.67 45l-5.34-4.5L8 45z" /><path {...line} stroke="#fff" strokeWidth="4" d="M16 13h16M16 21.5h16" /><path {...line} stroke={c} strokeWidth="4" d="M16 30h7" /></> },
  invoices: { family: "pay", draw: ({ a, b, c }) => <><path fill={b} d="M14 4h24a5 5 0 0 1 5 5v26a5 5 0 0 1-5 5h-3V17a6 6 0 0 0-6-6H9V9a5 5 0 0 1 5-5z" /><rect x="5" y="14" width="27" height="30" rx="5" fill={a} /><circle cx="18.5" cy="29" r="7" fill={c} /></> },
  assets: { family: "pay", draw: ({ a, b, c }) => <><path fill={c} d="M24 3 42.5 13 24 23 5.5 13z" /><path fill={a} d="M4 16.5 22.5 26.5V45L4 35z" /><path fill={b} d="M44 16.5 25.5 26.5V45L44 35z" /></> },
  performance: { family: "pay", draw: ({ a, b, c }) => <><path fill={b} d="M33 19 47 43H25z" /><path fill={a} d="M18.5 9 36 43H1z" /><circle cx="36" cy="9.5" r="5.5" fill={c} /></> },

  projects: { family: "work", draw: ({ a, b, c }) => <><rect x="4" y="4" width="12" height="40" rx="4" fill={a} /><rect x="18" y="4" width="12" height="25" rx="4" fill={b} /><rect x="32" y="4" width="12" height="14" rx="4" fill={c} /></> },
  tasks: { family: "work", draw: ({ a }) => <><rect x="3.5" y="3.5" width="41" height="41" rx="13" fill={a} /><path {...line} stroke="#fff" strokeWidth="6" d="M14 25l7 7 13.5-15" /></> },
  knowledge: { family: "work", draw: ({ a, b }) => <><path fill={a} d="M3 8.5 22.5 14v30L3 38.5z" /><path fill={b} d="M45 8.5 25.5 14v30L45 38.5z" /></> },

  setup: { family: "admin", draw: ({ a }) => <><path fill={a} stroke={a} strokeWidth="3" strokeLinejoin="round" d={HEX} /><path {...line} stroke="#fff" strokeWidth="3.5" d="M17 13.5v21M31 13.5v21" /><circle cx="17" cy="29" r="4.5" fill="#fff" /><circle cx="31" cy="19" r="4.5" fill="#fff" /></> },
  organization: { family: "admin", draw: ({ a, b }) => <><path fill={b} d="M5 14 23 4v40H5z" /><path fill={a} d="M26 18l17 8v18H26z" /></> },
  integrations: { family: "admin", draw: ({ a, b }) => <g {...line} strokeWidth="7"><circle cx="31.5" cy="24" r="12" stroke={b} /><circle cx="16.5" cy="24" r="12" stroke={a} /><path stroke={b} strokeLinecap="butt" d="M20.1 20.3a12 12 0 0 1 7.7-7.7" /></g> },
  connected: { family: "admin", draw: ({ a, b, c }) => <><circle cx="24" cy="24" r="10" fill={a} /><path {...line} stroke={b} strokeWidth="5" d="M24 14V8M32.7 29l5.2 3M15.3 29l-5.2 3" /><circle cx="24" cy="6.5" r="5" fill={c} /><circle cx="40" cy="33" r="5" fill={b} /><circle cx="8" cy="33" r="5" fill={b} /></> },
  audit: { family: "admin", draw: ({ a, b, c }) => <><path fill={a} d="M24 3l18 6.5V23c0 11-7.5 18.5-18 22C13.5 41.5 6 34 6 23V9.5z" /><path {...line} stroke="#fff" strokeWidth="4" d="M16 17h16M16 25h16M16 33h8" /><circle cx="35" cy="36" r="7" fill={c} /><circle cx="35" cy="36" r="2.5" fill={b} /></> },
  settings: { family: "admin", draw: ({ a, c }) => <><path fill={a} fillRule="evenodd" d={`${HEX}M24 13.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21z`} /><circle cx="24" cy="24" r="5.5" fill={c} /></> },
};

export function ModuleIcon({ name, className }: { name: string; className?: string }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const mark = MARKS[name];
  if (!mark) return null;
  const f = FAMILY[mark.family];
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("h-5 w-5 shrink-0", className)}>
      <defs>
        {(["a", "b"] as const).map(k => (
          <linearGradient key={k} id={`${id}${k}`} gradientUnits="userSpaceOnUse" x1="6" y1="3" x2="40" y2="45">
            <stop stopColor={f[k][0]} /><stop offset="1" stopColor={f[k][1]} />
          </linearGradient>
        ))}
      </defs>
      {mark.draw({ a: `url(#${id}a)`, b: `url(#${id}b)`, c: f.c })}
    </svg>
  );
}
