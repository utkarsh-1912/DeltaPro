"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeftRight, CalendarRange, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, Panel, PersonAvatar, StatusPill } from "@/components/page";
import { api } from "@/components/use-api";
import { NoTeams, RotaPicker, RotaStatus, TeamPicker, useScheduling, type RotaView } from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";

function WeekendSwap({ rota, onClose, onSaved }: { rota: RotaView; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [a, setA] = React.useState("");
  const [b, setB] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const count = (id: string) => rota.weekend.filter(w => w.memberId === id).length;
  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/scheduling/rotas/${rota.id}/swap`, { method: "POST", json: { kind: "WEEKEND", memberId1: a, memberId2: b } });
      toast({ title: "Weekend cover swapped" });
      onSaved();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn’t swap", description: e.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Swap weekend cover</DialogTitle><DialogDescription>Every weekend date of the first person moves to the second, and the other way round.</DialogDescription></DialogHeader>
        {[["Person who is covered", a, setA, b], ["Person covering", b, setB, a]].map(([label, value, set, other]) => (
          <div key={label as string} className="space-y-1.5">
            <FieldLabel>{label as string}</FieldLabel>
            <Select value={value as string} onValueChange={set as (v: string) => void}>
              <SelectTrigger><SelectValue placeholder="Pick a person" /></SelectTrigger>
              <SelectContent>{rota.members.filter(m => m.id !== other).map(m => <SelectItem key={m.id} value={m.id}>{m.name} · {count(m.id)} date(s)</SelectItem>)}</SelectContent>
            </Select>
          </div>
        ))}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!a || !b || saving} onClick={save}>{saving && <Loader2 className="animate-spin" />} Swap</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WeekendScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const { sel, board, rota, activeId } = useScheduling();
  const [swap, setSwap] = React.useState(false);
  const [savingDate, setSavingDate] = React.useState<string | null>(null);

  if (board.loading && !board.data) return <PageSkeleton />;
  const b = board.data;
  if (!b?.team) return <div className="space-y-5"><PageHeader title="Weekend cover" /><NoTeams /></div>;
  const r = rota.data;
  const name = (id: string) => r?.members.find(m => m.id === id)?.name ?? "Former member";
  const t = fmt.today();

  const reassign = async (date: string, memberId: string) => {
    if (!r) return;
    setSavingDate(date);
    try {
      await api(`/api/scheduling/rotas/${r.id}/weekend`, { method: "POST", json: { date, memberId } });
      rota.reload();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not saved", description: e.message });
    } finally {
      setSavingDate(null);
    }
  };

  const tally = r ? r.members.map(m => ({ m, n: r.weekend.filter(w => w.memberId === m.id).length })).filter(x => !x.m.fixedShiftId).sort((x, y) => y.n - x.n) : [];
  const max = Math.max(1, ...tally.map(x => x.n));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Weekend cover"
        description="One person at a time covers the team’s days off. The rotation carries on from the last rota, so it never restarts with the same person."
        actions={<>
          <TeamPicker board={b} value={b.team.id} onChange={id => sel.set({ team: id, rota: null })} />
          <RotaPicker rotas={b.rotas} value={activeId} onChange={id => sel.set({ rota: id })} />
          {b.canManage && r && r.weekend.length > 0 && <Button variant="outline" onClick={() => setSwap(true)}><ArrowLeftRight /> Swap</Button>}
        </>}
      />
      {!r ? (
        <div className="surface"><EmptyState icon={CalendarRange} title="No rota yet" description="Weekend cover is created with each rota." action={b.canManage ? <Button asChild><Link href="/rota?generate=1">Generate a rota</Link></Button> : undefined} /></div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <Panel title={<span className="flex items-center gap-2">{fmt.range(r.startDate, r.endDate)} <RotaStatus rota={r} /></span>} description={`${r.weekend.length} weekend date(s)`}>
            {r.weekend.length === 0 ? (
              <EmptyState title="No cover days in this period" description="Pick which days off need someone in Workforce setup, under Teams. It applies to the next rota." />
            ) : (
              <ul className="divide-y">
                {r.weekend.map(w => {
                  const days = Math.round((Date.parse(w.date) - Date.parse(t)) / 86400000);
                  return (
                    <li key={w.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium">{fmt.day(w.date, "weekday")}</p>
                        <p className="text-[12px] text-muted-foreground">{days < 0 ? "Done" : days === 0 ? "Today" : `In ${days} day${days > 1 ? "s" : ""}`}</p>
                      </div>
                      {b.canManage && days >= 0 ? (
                        <div className="flex items-center gap-2">
                          {savingDate === w.date && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                          <Select value={w.memberId} onValueChange={v => reassign(w.date, v)}>
                            <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
                            <SelectContent>{r.members.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <span className="flex items-center gap-2 text-[13px]"><PersonAvatar name={name(w.memberId)} size="xs" />{name(w.memberId)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <div className="space-y-5">
            <Panel title="Load this period" description="People with a fixed shift are not in the weekend rotation.">
              <ul className="space-y-2.5 p-4">
                {tally.map(({ m, n }) => (
                  <li key={m.id} className="text-[13px]">
                    <div className="flex justify-between"><span>{m.name}</span><span className="tabular text-muted-foreground">{n}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(n / max) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </Panel>
            {r.weekendSwaps.length > 0 && (
              <Panel title="Weekend swaps">
                <ul className="divide-y">{r.weekendSwaps.map((s, i) => (
                  <li key={i} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                    <span>{name(s.memberId2)} covered {name(s.memberId1)}</span>
                    <StatusPill status={s.neutralized ? "DONE" : "PENDING"} label={s.neutralized ? "Paid back" : "Owed"} />
                  </li>
                ))}</ul>
              </Panel>
            )}
          </div>
        </div>
      )}
      {swap && r && <WeekendSwap rota={r} onClose={() => setSwap(false)} onSaved={() => { setSwap(false); rota.reload(); }} />}
    </div>
  );
}

export default function WeekendPage() {
  return <React.Suspense fallback={<PageSkeleton />}><WeekendScreen /></React.Suspense>;
}
