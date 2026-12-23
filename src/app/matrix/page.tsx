"use client";

import * as React from "react";
import { Download, Flame, LineChart, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, PageHeader, PageSkeleton, Panel, PersonAvatar, Segmented, Stat, StatGrid, StatusPill, downloadCsv } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { NoTeams, TeamPicker, useSchedulingSelection, type Board } from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";
import { cn } from "@/lib/utils";

type Insights = {
  months: number;
  rotaCount: number;
  canManage: boolean;
  shifts: { id: string; name: string; color: string; isExtreme: boolean }[];
  people: { memberId: string; name: string; byShift: Record<string, number>; periods: number; extreme: number; weekends: number; supportWeeks: number; owed: number; load: number }[];
  unevenness: number;
  swaps: { rotaId: string; startDate: string; kind: "SHIFT" | "WEEKEND"; index: number; a: string; b: string; settled: boolean; at?: string }[];
  matrix: { columns: { id: string; startDate: string; endDate: string }[]; rows: { memberId: string; name: string; cells: (string | null)[] }[] };
};

function InsightsScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const sel = useSchedulingSelection();
  const board = useApi<Board>(`/api/scheduling/board${sel.teamId ? `?teamId=${sel.teamId}` : ""}`);
  const [months, setMonths] = React.useState<"3" | "6" | "12">("3");
  const teamId = board.data?.team?.id;
  const data = useApi<Insights>(teamId ? `/api/scheduling/insights?teamId=${teamId}&months=${months}` : null);

  if (board.loading && !board.data) return <PageSkeleton />;
  if (!board.data?.team) return <div className="space-y-5"><PageHeader title="Rota insights" /><NoTeams /></div>;
  const d = data.data;
  const shiftById = new Map((d?.shifts ?? []).map(s => [s.id, s]));
  const maxLoad = Math.max(1, ...(d?.people ?? []).map(p => p.load));
  const owed = (d?.swaps ?? []).filter(s => !s.settled).length;

  const settle = async (s: Insights["swaps"][number], settled: boolean) => {
    try {
      await api(`/api/scheduling/rotas/${s.rotaId}/settle`, { method: "POST", json: { kind: s.kind, index: s.index, settled } });
      data.reload();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not saved", description: e.message });
    }
  };
  const exportCsv = () => {
    if (!d) return;
    downloadCsv(`rota-fairness-${board.data!.team!.name}.csv`, d.people.map(p => ({
      Person: p.name, Periods: p.periods, ...Object.fromEntries(d.shifts.map(s => [s.name, p.byShift[s.id] ?? 0])), "Extreme periods": p.extreme, Weekends: p.weekends, "Support weeks": p.supportWeeks, "Swaps owed": p.owed, "Load score": p.load,
    })));
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rota insights"
        description="Is the load shared fairly? Shift mix, extreme shifts, weekends and support duty per person, plus swaps still owed."
        actions={<>
          <TeamPicker board={board.data} value={teamId ?? null} onChange={id => sel.set({ team: id })} />
          <Segmented value={months} onChange={setMonths} options={[{ value: "3", label: "3 months" }, { value: "6", label: "6 months" }, { value: "12", label: "12 months" }]} />
          <Button variant="outline" onClick={exportCsv} disabled={!d?.people.length}><Download /> CSV</Button>
        </>}
      />
      {!d ? <PageSkeleton /> : d.rotaCount === 0 ? (
        <div className="surface"><EmptyState icon={LineChart} title="No published rotas in this window" description="Insights appear once rotas have been published." /></div>
      ) : (
        <>
          <StatGrid>
            <Stat label="Published rotas" value={d.rotaCount} hint={`Last ${d.months} months`} />
            <Stat label="Unevenness" value={d.unevenness.toFixed(2)} icon={Scale} tone={d.unevenness > 0.35 ? "warn" : "ok"} hint={d.unevenness > 0.35 ? "Load is noticeably uneven" : "Load is shared evenly"} />
            <Stat label="Extreme periods" value={d.people.reduce((s, p) => s + p.extreme, 0)} icon={Flame} hint="Night or other extreme shifts" />
            <Stat label="Swaps owed" value={owed} tone={owed ? "warn" : "default"} hint="Not yet paid back" />
          </StatGrid>

          <Panel title="Load per person" description="Load = periods + 2 × extreme + 1.5 × weekends + 0.5 × support weeks.">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className="table-head">Person</th>
                    {d.shifts.map(s => <th key={s.id} className="table-head text-center"><span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />{s.name}</span></th>)}
                    <th className="table-head text-center">Weekends</th>
                    <th className="table-head text-center">Support</th>
                    <th className="table-head text-center">Owes</th>
                    <th className="table-head w-[220px]">Load</th>
                  </tr>
                </thead>
                <tbody>
                  {d.people.map(p => (
                    <tr key={p.memberId} className="table-row">
                      <td className="table-cell"><span className="flex items-center gap-2"><PersonAvatar name={p.name} size="xs" />{p.name}</span></td>
                      {d.shifts.map(s => <td key={s.id} className={cn("table-cell text-center tabular", !p.byShift[s.id] && "text-subtle")}>{p.byShift[s.id] ?? 0}</td>)}
                      <td className="table-cell text-center tabular">{p.weekends}</td>
                      <td className="table-cell text-center tabular">{p.supportWeeks}</td>
                      <td className={cn("table-cell text-center tabular", p.owed ? "text-warning" : "text-subtle")}>{p.owed}</td>
                      <td className="table-cell">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(p.load / maxLoad) * 100}%` }} /></div>
                          <span className="w-9 text-right tabular text-muted-foreground">{p.load.toFixed(1)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="History" description="Each column is a published rota period.">
            <div className="overflow-x-auto">
              <table className="text-[12.5px]">
                <thead>
                  <tr className="border-b">
                    <th className="table-head sticky left-0 bg-background">Person</th>
                    {d.matrix.columns.map(c => <th key={c.id} className="table-head px-1.5 text-center font-normal">{fmt.day(c.startDate, "short")}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {d.matrix.rows.map(r => (
                    <tr key={r.memberId} className="border-b last:border-0">
                      <td className="table-cell sticky left-0 whitespace-nowrap bg-background py-1.5">{r.name}</td>
                      {r.cells.map((c, i) => {
                        const s = c && c !== "OFF" ? shiftById.get(c) : null;
                        return (
                          <td key={i} className="px-1 py-1">
                            <div
                              title={s ? s.name : c === "OFF" ? "Off" : "Not on the team"}
                              className={cn("flex h-6 min-w-[56px] items-center justify-center rounded text-[11px] font-medium", !c && "bg-transparent", c === "OFF" && "border border-dashed text-subtle", s && "tint")}
                              style={s ? ({ "--c": s.color } as React.CSSProperties) : undefined}
                            >
                              {s ? s.name.slice(0, 8) : c === "OFF" ? "Off" : ""}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Swap log" description="Turn on “Paid back” once the covered person has returned the favour.">
            {d.swaps.length === 0 ? <EmptyState title="No swaps in this window" /> : (
              <ul className="divide-y">
                {d.swaps.map(s => (
                  <li key={`${s.rotaId}-${s.kind}-${s.index}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                    <span className="min-w-0 flex-1"><span className="font-medium">{s.b}</span> covered <span className="font-medium">{s.a}</span> <span className="text-muted-foreground">· {s.kind === "SHIFT" ? "shift" : "weekend"} · rota of {fmt.day(s.startDate, "short")}</span></span>
                    <StatusPill status={s.settled ? "DONE" : "PENDING"} label={s.settled ? "Paid back" : "Owed"} />
                    {d.canManage && <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Switch checked={s.settled} onCheckedChange={v => settle(s, v)} /> Paid back</label>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

export default function MatrixPage() {
  return <React.Suspense fallback={<PageSkeleton />}><InsightsScreen /></React.Suspense>;
}
