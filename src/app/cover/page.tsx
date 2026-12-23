"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Check, Loader2, Search, UserRoundCheck, UserRoundX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, PersonAvatar, StatusPill } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { ShiftChip, type Board } from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";
import { cn } from "@/lib/utils";

type Cover = {
  id: string; status: "OPEN" | "FILLED" | "CANCELLED"; startDate: string; endDate: string; team: string; reason: string | null;
  member: string | null; coveredBy: string | null; shift: { name: string; startTime: string; endTime: string; color: string; isExtreme: boolean } | null;
  offers: { memberId: string; name: string | null; status: string }[]; can: { manage: boolean; respond: boolean; cancel: boolean };
};
type Ranked = { candidates: { memberId: string; name: string; how: "OFF" | "MOVE"; score: number; reasons: string[] }[]; ruledOut: { memberId: string; name: string; reason: string }[]; asked: string[] };

function NewCover({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const { data: session } = useSession();
  const board = useApi<Board>("/api/scheduling/board");
  const manage = !!board.data?.canManage;
  const [f, setF] = React.useState({ memberId: "me", startDate: fmt.today(), endDate: fmt.today(), reason: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/scheduling/covers", { method: "POST", json: { ...f, memberId: f.memberId === "me" ? undefined : f.memberId, reason: f.reason || null } });
      toast({ title: "Cover requested" });
      onSaved();
    } catch (err: any) { setError(err.message); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>Who can’t work?</DialogTitle><DialogDescription>This asks for a stand-in. It doesn’t book leave.</DialogDescription></DialogHeader>
          {manage && (
            <div className="space-y-1.5"><FieldLabel>Person</FieldLabel>
              <Select value={f.memberId} onValueChange={v => setF({ ...f, memberId: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="me">Me</SelectItem>{board.data!.members.filter(m => m.userId !== session?.user?.id).map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><FieldLabel htmlFor="cv-a">First day</FieldLabel><Input id="cv-a" type="date" required min={fmt.today()} value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="cv-b">Last day</FieldLabel><Input id="cv-b" type="date" required min={f.startDate} value={f.endDate} onChange={e => setF({ ...f, endDate: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel htmlFor="cv-r">Reason (optional)</FieldLabel><Input id="cv-r" maxLength={300} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /><p className="text-[12px] text-muted-foreground">Only the team lead sees this, not the people asked to cover.</p></div>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Request cover</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Finder({ cover, onClose, onSaved }: { cover: Cover; onClose: () => void; onSaved: () => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const ranked = useApi<Ranked>(`/api/scheduling/covers/${cover.id}`);
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const d = ranked.data;
  const free = d?.candidates.filter(c => !d.asked.includes(c.memberId)) ?? [];
  const chosen = picked ?? free.slice(0, 1).map(c => c.memberId);
  const toggle = (id: string) => setPicked(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id]);
  const send = async () => {
    setSaving(true);
    try {
      await api(`/api/scheduling/covers/${cover.id}`, { method: "PATCH", json: { action: "offer", memberIds: chosen } });
      toast({ title: chosen.length === 1 ? "Asked 1 person" : `Asked ${chosen.length} people`, description: "The first to accept takes the shift." });
      onSaved();
    } catch (e: any) { toast({ variant: "destructive", title: "Nobody was asked", description: e.message }); setSaving(false); ranked.reload(); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Who can cover {cover.member}?</DialogTitle><DialogDescription>{cover.shift?.name}, {fmt.range(cover.startDate, cover.endDate, "weekday")}. Checked for leave, rest, hours and minimum staffing.</DialogDescription></DialogHeader>
        {ranked.loading && !d ? <div className="flex items-center gap-2 py-8 text-[13px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking everyone’s rest and shifts…</div>
          : ranked.error ? <p role="alert" className="text-[13px] text-destructive">{ranked.error.message}</p> : d && (
            <div className="max-h-[52vh] space-y-4 overflow-y-auto pr-1">
              {d.candidates.length === 0 && <p className="rounded-lg border px-3.5 py-3 text-[13px]">Nobody on this team can cover without breaking a rule. The reasons are below; you could shorten the days, or change the rota.</p>}
              <ul className="space-y-1.5">
                {d.candidates.map(c => {
                  const asked = d.asked.includes(c.memberId), on = chosen.includes(c.memberId) && !asked;
                  return (
                    <li key={c.memberId}>
                      <button type="button" role="checkbox" aria-checked={on || asked} disabled={asked} onClick={() => toggle(c.memberId)} className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors enabled:hover:border-ring/50", on && "border-primary bg-accent")}>
                        <PersonAvatar name={c.name} size="sm" />
                        <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-medium">{c.name}</span><span className="block text-[12px] text-muted-foreground">{c.reasons.join(" · ")}</span></span>
                        {asked ? <span className="text-[12px] text-muted-foreground">Asked</span> : <span className={cn("flex h-5 w-5 items-center justify-center rounded-md border", on && "border-primary bg-primary text-primary-foreground")}>{on && <Check className="h-3.5 w-3.5" />}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {d.ruledOut.length > 0 && <details className="text-[13px]" open={!d.candidates.length}><summary className="cursor-pointer text-muted-foreground">Can’t cover ({d.ruledOut.length})</summary><ul className="mt-2 divide-y rounded-lg border">{d.ruledOut.map(r => <li key={r.memberId} className="flex justify-between gap-4 px-3 py-2"><span>{r.name}</span><span className="text-right text-muted-foreground">{r.reason}</span></li>)}</ul></details>}
            </div>
          )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button><Button disabled={!chosen.length || saving || !d} onClick={send}>{saving && <Loader2 className="animate-spin" />} Ask {chosen.length > 1 ? `${chosen.length} people` : chosen.length === 1 ? free.find(c => c.memberId === chosen[0])?.name ?? "" : ""}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CoverScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const wantsNew = useSearchParams().get("new");
  const list = useApi<Cover[]>("/api/scheduling/covers");
  const [creating, setCreating] = React.useState(false);
  const [finding, setFinding] = React.useState<Cover | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  React.useEffect(() => { if (wantsNew) setCreating(true); }, [wantsNew]);
  if (list.loading && !list.data) return <PageSkeleton />;
  const act = async (c: Cover, action: string, done: string) => {
    setBusy(c.id);
    try { await api(`/api/scheduling/covers/${c.id}`, { method: "PATCH", json: { action } }); toast({ title: done }); }
    catch (e: any) { toast({ variant: "destructive", title: "Couldn’t update", description: e.message }); }
    finally { setBusy(null); list.reload(); }
  };
  const rows = list.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Cover" description="When someone can’t work, find a stand-in who is rested and free. The first to accept takes the shift." actions={<Button onClick={() => setCreating(true)}><UserRoundX /> Someone can’t work</Button>} />
      <div className="surface">
        {rows.length === 0 ? <EmptyState icon={UserRoundCheck} title={list.error ? "Couldn’t load cover requests" : "Every shift is covered"} description={list.error?.message ?? "Requests from the last two weeks and any still open show up here."} /> : (
          <ul className="divide-y">
            {rows.map(c => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
                <PersonAvatar name={c.member ?? "?"} />
                <div className="min-w-0 flex-1 basis-64">
                  <p className="text-[14px] font-medium">{c.can.respond ? `Can you cover ${c.member}?` : `${c.member} can’t work`}</p>
                  <p className="text-[12.5px] text-muted-foreground">{fmt.range(c.startDate, c.endDate, "weekday")} · {c.team}{c.reason ? ` · ${c.reason}` : ""}</p>
                  {c.offers.length > 0 && c.status === "OPEN" && <p className="mt-1 text-[12.5px] text-muted-foreground">Asked {c.offers.map(o => `${o.name}${o.status === "DECLINED" ? " (said no)" : ""}`).join(", ")}</p>}
                </div>
                <ShiftChip shift={c.shift} />
                {c.status === "FILLED" ? <StatusPill status="DONE" label={`Covered by ${c.coveredBy}`} /> : c.status === "CANCELLED" ? <StatusPill status="CANCELLED" /> : (
                  <div className="flex gap-2">
                    {c.can.respond && <><Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => act(c, "decline", "Thanks for answering")}><X /> No</Button><Button size="sm" disabled={busy === c.id} onClick={() => act(c, "accept", "The shift is yours")}><Check /> Yes, I’ll cover</Button></>}
                    {c.can.cancel && <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => act(c, "cancel", "Request cancelled")}>Cancel</Button>}
                    {c.can.manage && <Button size="sm" onClick={() => setFinding(c)}><Search /> Find cover</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {creating && <NewCover onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {finding && <Finder cover={finding} onClose={() => setFinding(null)} onSaved={() => { setFinding(null); list.reload(); }} />}
    </div>
  );
}

export default function CoverPage() {
  return <React.Suspense fallback={<PageSkeleton />}><CoverScreen /></React.Suspense>;
}
