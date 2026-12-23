"use client";

import * as React from "react";
import Link from "next/link";
import { Check, LifeBuoy, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, PageHeader, PageSkeleton, PersonAvatar } from "@/components/page";
import { api } from "@/components/use-api";
import { NoTeams, RotaPicker, RotaStatus, ShiftChip, TeamPicker, useScheduling } from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";
import { cn } from "@/lib/utils";

/** Ad-hoc support duty: who is on call for escalations each week, on top of their shift. */
function SupportScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const { sel, board, rota, activeId } = useScheduling();
  const [adhoc, setAdhoc] = React.useState<Record<string, Record<string, boolean>>>({});
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const r = rota.data;

  React.useEffect(() => {
    if (r) {
      setAdhoc(r.adhoc ?? {});
      setNotes(r.comments ?? {});
    }
  }, [r]);

  if (board.loading && !board.data) return <PageSkeleton />;
  const b = board.data;
  if (!b?.team) return <div className="space-y-5"><PageHeader title="Support duty" /><NoTeams /></div>;

  const dirty = r ? JSON.stringify(adhoc) !== JSON.stringify(r.adhoc ?? {}) || JSON.stringify(notes) !== JSON.stringify(r.comments ?? {}) : false;
  const manage = b.canManage;
  const shiftById = new Map(b.shifts.map(s => [s.id, s]));
  const toggle = (memberId: string, week: number) => {
    if (!manage) return;
    setAdhoc(prev => ({ ...prev, [memberId]: { ...(prev[memberId] ?? {}), [String(week)]: !prev[memberId]?.[String(week)] } }));
  };
  const save = async () => {
    if (!r) return;
    setSaving(true);
    try {
      await api(`/api/scheduling/rotas/${r.id}`, { method: "PATCH", json: { version: r.version, adhoc, comments: notes } });
      toast({ title: "Support duty saved" });
      rota.reload();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not saved", description: e.message });
    } finally {
      setSaving(false);
    }
  };
  const weekCount = (w: number) => Object.values(adhoc).filter(x => x?.[String(w)]).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Support duty"
        description="Pick who handles escalations each week, on top of their normal shift. Counts feed Rota insights."
        actions={<>
          <TeamPicker board={b} value={b.team.id} onChange={id => sel.set({ team: id, rota: null })} />
          <RotaPicker rotas={b.rotas} value={activeId} onChange={id => sel.set({ rota: id })} />
        </>}
      />
      {!r ? (
        <div className="surface"><EmptyState icon={LifeBuoy} title="No rota yet" description="Support duty is planned per rota period." action={manage ? <Button asChild><Link href="/rota?generate=1">Generate a rota</Link></Button> : undefined} /></div>
      ) : (
        <div className="surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex items-center gap-2"><h2 className="section-title">{fmt.range(r.startDate, r.endDate)}</h2><RotaStatus rota={r} /></div>
            {manage && (
              <div className="flex items-center gap-2">
                {dirty && <span className="text-[12.5px] text-muted-foreground">Unsaved changes</span>}
                <Button variant="ghost" size="sm" disabled={!dirty || saving} onClick={() => { setAdhoc(r.adhoc ?? {}); setNotes(r.comments ?? {}); }}><RotateCcw /> Reset</Button>
                <Button size="sm" disabled={!dirty || saving} onClick={save}>{saving ? <Loader2 className="animate-spin" /> : <Check />} Save</Button>
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className="table-head sticky left-0 bg-muted/40">Person</th>
                  <th className="table-head">Shift</th>
                  {r.weeks.map(w => (
                    <th key={w.index} className="table-head text-center">
                      Week {w.index + 1}
                      <span className="block text-[11px] font-normal text-subtle">{fmt.day(w.start, "short")} – {fmt.day(w.end, "short")}</span>
                    </th>
                  ))}
                  <th className="table-head min-w-[220px]">Note</th>
                </tr>
              </thead>
              <tbody>
                {r.members.map(m => (
                  <tr key={m.id} className="table-row">
                    <td className="table-cell sticky left-0 bg-background"><span className="flex items-center gap-2"><PersonAvatar name={m.name} size="xs" />{m.name}</span></td>
                    <td className="table-cell"><ShiftChip compact shift={r.assignments[m.id] ? shiftById.get(r.assignments[m.id]!) : null} /></td>
                    {r.weeks.map(w => {
                      const on = !!adhoc[m.id]?.[String(w.index)];
                      return (
                        <td key={w.index} className="table-cell text-center">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            aria-label={`${m.name}, week ${w.index + 1}`}
                            disabled={!manage}
                            onClick={() => toggle(m.id, w.index)}
                            className={cn("inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "bg-background enabled:hover:border-foreground/30", !manage && "cursor-default")}
                          >
                            {on && <Check className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                      );
                    })}
                    <td className="table-cell">
                      {manage
                        ? <Input value={notes[m.id] ?? ""} onChange={e => setNotes(n => ({ ...n, [m.id]: e.target.value }))} placeholder="Optional" className="h-7" />
                        : <span className="text-muted-foreground">{notes[m.id] || "—"}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-muted/30">
                <tr>
                  <td className="table-cell font-medium" colSpan={2}>On duty</td>
                  {r.weeks.map(w => <td key={w.index} className={cn("table-cell text-center tabular", weekCount(w.index) === 0 && "text-warning")}>{weekCount(w.index)}</td>)}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SupportPage() {
  return <React.Suspense fallback={<PageSkeleton />}><SupportScreen /></React.Suspense>;
}
