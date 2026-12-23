import * as React from "react";

/** Small drawings for the landing page, one per module. They draw themselves as the card scrolls in (see .art in globals.css). */
const V = "#8d78ff", C = "#22d3ee", A = "#ffb020";
const order = (i: number) => ({ "--i": i }) as React.CSSProperties;
const faint = "fill-foreground/10";

const ART: Record<string, React.ReactNode> = {
  // Worked hours beside planned hours, a week of them.
  attendance: [46, 58, 40, 62, 52].map((h, i) => (
    <g key={i}>
      <rect x={14 + i * 45} y={84 - 56} width="12" height="56" rx="4" className={faint} />
      <rect x={29 + i * 45} y={84 - h} width="12" height={h} rx="4" fill={i === 3 ? C : V} className="art-up" style={order(i)} />
    </g>
  )),
  // A month with a holiday and a week away.
  timeoff: Array.from({ length: 28 }, (_, i) => {
    const away = i >= 15 && i <= 18, holiday = i === 19;
    return <g key={i}><rect x={13 + (i % 7) * 31} y={6 + Math.floor(i / 7) * 21} width="26" height="16" rx="4" className={faint} />{(away || holiday) && <rect x={13 + (i % 7) * 31} y={6 + Math.floor(i / 7) * 21} width="26" height="16" rx="4" fill={holiday ? A : C} className="art-pop" style={order(i - 15)} />}</g>;
  }),
  // Everyone moves one step through the shifts.
  rota: Array.from({ length: 20 }, (_, i) => {
    const row = Math.floor(i / 5), day = i % 5;
    return <rect key={i} x={13 + day * 44} y={5 + row * 21} width="39" height="16" rx="5" fill={[V, C, A, "currentColor"][(row + day) % 4]} opacity={(row + day) % 4 === 3 ? 0.12 : 1} className="art-side" style={order(row + day)} />;
  }),
  // Gross, made of what is kept and what is taken off.
  payroll: [[150, 44, 20], [112, 34, 14], [172, 26, 12]].map(([net, tax, other], i) => (
    <g key={i} className="art-side" style={order(i * 2)}>
      <rect x="13" y={8 + i * 28} width={net} height="18" rx="5" fill={V} />
      <rect x={16 + net} y={8 + i * 28} width={tax} height="18" rx="5" fill={C} />
      <rect x={19 + net + tax} y={8 + i * 28} width={other} height="18" rx="5" fill={A} />
    </g>
  )),
  // Three invoices, three currencies.
  invoices: ["€", "¥", "R$"].map((s, i) => (
    <g key={s} className="art-up" style={order(i * 2)}>
      <rect x={16 + i * 74} y={8 + i * 3} width="60" height="76" rx="8" className="fill-card stroke-border" strokeWidth="1.5" />
      <text x={46 + i * 74} y={40 + i * 3} textAnchor="middle" className="font-mono" fontSize="18" fill={[V, C, A][i]}>{s}</text>
      <path d={`M${28 + i * 74} ${56 + i * 3}h36M${28 + i * 74} ${66 + i * 3}h22`} className="stroke-foreground/20" strokeWidth="4" strokeLinecap="round" />
    </g>
  )),
  // Key results, each part of the way there.
  performance: [0.82, 0.6, 0.38].map((p, i) => (
    <g key={i} transform={`rotate(-90 ${46 + i * 74} 45)`} fill="none" strokeWidth="9" strokeLinecap="round">
      <circle cx={46 + i * 74} cy="45" r="27" className="stroke-foreground/10" />
      <circle cx={46 + i * 74} cy="45" r="27" stroke={[V, C, A][i]} pathLength={1} strokeDasharray={`${p} 1`} className="art-ring" style={order(i * 2)} />
    </g>
  )),
};

export function ModuleArt({ name }: { name: string }) {
  return <svg viewBox="0 0 240 90" aria-hidden className="art h-[104px] w-full overflow-visible">{ART[name]}</svg>;
}
