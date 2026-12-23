"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  ArrowLeftRight, CalendarPlus, Download, Flame, LayoutGrid, Loader2, MoreHorizontal, Pencil, Rows3, Send, Shuffle, Trash2, Eye,
} from "lucide-react";
import { AskIcon } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, Panel, PersonAvatar, Segmented, Stat, StatGrid, Tag } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import {
  GuardList, NoTeams, RotaPicker, RotaStatus, ShiftChip, TeamPicker, WarningList, useScheduling,
  type Board, type GuardNote, type RotaView, type Shift, type Warning,
} from "@/components/scheduling/shared";
import { useRegion } from "@/components/region";

// ---------------------------------------------------------------- Generate

type Preview = { guard: GuardNote[]; seed: string; startDate: string; endDate: string; assignments: Record<string, string | null>; warnings: Warning[]; weekend: { date: string; memberId: string }[]; overlapping: { startDate: string; endDate: string } | null };

function GenerateDialog({ board, onClose, onCreated }: { board: Board; onClose: () => void; onCreated: (id: string) => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const last = board.rotas[0];
  // The day after the last rota, or the start of next week.
  const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const now = fmt.today();
  const defaultStart = last ? plus(last.endDate, 1) : plus(now, 7 - ((new Date(`${now}T00:00:00Z`).getUTCDay() - fmt.region.weekStart + 7) % 7));
  const [startDate, setStart] = React.useState(defaultStart);
  const [weeks, setWeeks] = React.useState("2");
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState<null | "preview" | "draft" | "publish">(null);
  const memberById = new Map(board.members.map(m => [m.id, m]));

  const run = async (mode: "preview" | "draft" | "publish", seed?: string) => {
    setBusy(mode);
    try {
      const res = await api("/api/scheduling/rotas", { method: "POST", json: { teamId: board.team!.id, startDate, weeks: Number(weeks), mode, seed: seed ?? preview?.seed } });
      if (mode === "preview") setPreview(res);
      else {
        toast({ title: mode === "publish" ? "Rota published" : "Draft saved", description: mode === "publish" ? "The team has been notified and calendars will update." : "Only managers can see it until you publish." });
        onCreated(res.id);
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn’t generate", description: e.message });
    } finally {
      setBusy(null);
    }
  };

  const byShift = board.shifts.map(s => ({ shift: s, people: Object.entries(preview?.assignments ?? {}).filter(([, v]) => v === s.id).map(([id]) => memberById.get(id)?.name ?? "?") }));
  const off = Object.entries(preview?.assignments ?? {}).filter(([, v]) => !v).map(([id]) => memberById.get(id)?.name ?? "?");

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Generate a rota for {board.team?.name}</DialogTitle>
          <DialogDescription>The engine rotates people forward, respects fixed shifts, leave and min/max staffing, and avoids back-to-back extreme shifts. Preview first; nothing is saved until you choose.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
          <div className="space-y-1.5"><FieldLabel htmlFor="g-start">First day</FieldLabel><Input id="g-start" type="date" value={startDate} onChange={e => { setStart(e.target.value); setPreview(null); }} /></div>
          <div className="space-y-1.5"><FieldLabel>Length</FieldLabel>
            <Select value={weeks} onValueChange={v => { setWeeks(v); setPreview(null); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{[1, 2, 3, 4, 6, 8].map(w => <SelectItem key={w} value={String(w)}>{w} week{w > 1 ? "s" : ""}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button variant="outline" onClick={() => run("preview")} disabled={!!busy}>
            {busy === "preview" ? <Loader2 className="animate-spin" /> : <Eye />} Preview
          </Button>
        </div>

        {preview && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-muted-foreground">{fmt.range(preview.startDate, preview.endDate)} · {Object.values(preview.assignments).filter(Boolean).length} people placed</p>
              <Button variant="ghost" size="sm" onClick={() => run("preview", Math.random().toString(36).slice(2, 10))} disabled={!!busy}><Shuffle /> Try another</Button>
            </div>
            {preview.overlapping && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">This overlaps the rota for {fmt.range(preview.overlapping.startDate.slice(0, 10), preview.overlapping.endDate.slice(0, 10))}. Delete it or pick a later start to save.</p>}
            <WarningList warnings={preview.warnings} />
            <GuardList notes={preview.guard ?? []} />
            <div className="grid max-h-[300px] gap-2 overflow-y-auto sm:grid-cols-2">
              {byShift.map(({ shift, people }) => (
                <div key={shift.id} className="rounded-md border p-2.5">
                  <div className="flex items-center justify-between"><ShiftChip shift={shift} /><span className="text-[11.5px] tabular text-muted-foreground">{people.length}/{shift.minTeam}–{shift.maxTeam}</span></div>
                  <p className="mt-2 text-[13px]">{people.join(", ") || <span className="text-muted-foreground">Nobody</span>}</p>
                </div>
              ))}
              {off.length > 0 && <div className="rounded-md border border-dashed p-2.5"><ShiftChip shift={null} /><p className="mt-2 text-[13px] text-muted-foreground">{off.join(", ")}</p></div>}
            </div>
            {preview.weekend.length > 0 && <p className="text-[12.5px] text-muted-foreground">Weekend cover: {preview.weekend.map(w => `${fmt.day(w.date, "short")} ${memberById.get(w.memberId)?.name ?? ""}`).join(" · ")}</p>}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="outline" disabled={!preview || !!preview.overlapping || !!busy} onClick={() => run("draft")}>{busy === "draft" && <Loader2 className="animate-spin" />} Save draft</Button>
          <Button disabled={!preview || !!preview.overlapping || !!busy} onClick={() => run("publish")}>{busy === "publish" ? <Loader2 className="animate-spin" /> : <Send />} Publish</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Edit person / swap

function EditAssignment({ rota, shifts, memberId, onClose, onSaved }: { rota: RotaView; shifts: Shift[]; memberId: string; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const member = rota.members.find(m => m.id === memberId)!;
  const [shiftId, setShiftId] = React.useState(rota.assignments[memberId] ?? "OFF");
  const [note, setNote] = React.useState(rota.comments[memberId] ?? "");
  const [saving, setSaving] = React.useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/scheduling/rotas/${rota.id}`, { method: "PATCH", json: { version: rota.version, assignments: { [memberId]: shiftId === "OFF" ? null : shiftId }, comments: { [memberId]: note } } });
      toast({ title: "Saved", description: `${member.name}'s assignment was updated.` });
      onSaved();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not saved", description: e.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Change {member.name}</DialogTitle><DialogDescription>Manual changes are marked as overrides in the rota history.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><FieldLabel>Shift</FieldLabel>
          <Select value={shiftId} onValueChange={setShiftId}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {shifts.map(s => <SelectItem key={s.id} value={s.id}>{s.name} · {s.startTime}–{s.endTime}</SelectItem>)}
              <SelectItem value="OFF">Off / not working</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5"><FieldLabel htmlFor="note">Note</FieldLabel><Textarea id="note" value={note} onChange={e => setNote(e.target.value)} placeholder="Visible to the team, e.g. covering for Priya" /></div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SwapDialog({ rota, shifts, kind, onClose, onSaved }: { rota: RotaView; shifts: Shift[]; kind: "SHIFT" | "WEEKEND"; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [a, setA] = React.useState<string>("");
  const [b, setB] = React.useState<string>("");
  const [saving, setSaving] = React.useState(false);
  const shiftName = (id: string) => shifts.find(s => s.id === rota.assignments[id])?.name ?? "Off";
  const label = (id: string) => kind === "SHIFT" ? shiftName(id) : `${rota.weekend.filter(w => w.memberId === id).length} weekend(s)`;
  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/scheduling/rotas/${rota.id}/swap`, { method: "POST", json: { kind, memberId1: a, memberId2: b } });
      toast({ title: "Swapped", description: "The swap is logged so you can track who owes a shift back." });
      onSaved();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Couldn’t swap", description: e.message });
    } finally {
      setSaving(false);
    }
  };
  const Picker = ({ value, onChange, exclude }: { value: string; onChange: (v: string) => void; exclude: string }) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue placeholder="Pick a person" /></SelectTrigger>
      <SelectContent>{rota.members.filter(m => m.id !== exclude).map(m => <SelectItem key={m.id} value={m.id}>{m.name} · {label(m.id)}</SelectItem>)}</SelectContent>
    </Select>
  );
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Swap {kind === "SHIFT" ? "shifts" : "weekend cover"}</DialogTitle><DialogDescription>Applies right away. People can also ask for swaps themselves from Swap requests.</DialogDescription></DialogHeader>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <div className="space-y-1.5"><FieldLabel>Person who is covered</FieldLabel><Picker value={a} onChange={setA} exclude={b} /></div>
          <ArrowLeftRight className="mb-2 hidden h-4 w-4 text-muted-foreground sm:block" />
          <div className="space-y-1.5"><FieldLabel>Person covering</FieldLabel><Picker value={b} onChange={setB} exclude={a} /></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!a || !b || saving}>{saving && <Loader2 className="animate-spin" />} Swap</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- AI explanation

function ExplainPanel({ rotaId, onClose }: { rotaId: string; onClose: () => void }) {
  const [state, setState] = React.useState<{ loading: boolean; error?: string; data?: { summary: string; perMember: { member: string; reason: string }[]; risks: string[] } }>({ loading: true });
  React.useEffect(() => {
    api("/api/ai/explain-rota", { method: "POST", json: { generationId: rotaId } })
      .then(data => setState({ loading: false, data }))
      .catch(e => setState({ loading: false, error: e.message }));
  }, [rotaId]);
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><AskIcon className="h-4 w-4" /> Why the rota looks like this</DialogTitle><DialogDescription>Written by AI from the engine’s rules and this rota’s data. Check anything that matters.</DialogDescription></DialogHeader>
        {state.loading ? <div className="flex items-center gap-2 py-6 text-[13px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Reading the rota…</div>
          : state.error ? <p className="text-[13px] text-destructive">{state.error}</p>
          : state.data && (
            <div className="max-h-[420px] space-y-4 overflow-y-auto text-[13.5px]">
              <p>{state.data.summary}</p>
              {state.data.risks.length > 0 && <div><p className="label-caps mb-1">Risks</p><ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">{state.data.risks.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
              <div><p className="label-caps mb-1">Per person</p><ul className="divide-y rounded-md border">{state.data.perMember.map(p => <li key={p.member} className="px-3 py-2"><span className="font-medium">{p.member}</span> <span className="text-muted-foreground">— {p.reason}</span></li>)}</ul></div>
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- My schedule

type Mine = { shifts: { rotaId: string; team: string; startDate: string; endDate: string; shift: { name: string; startTime: string; endTime: string; color: string; isExtreme: boolean } | null }[]; weekends: { team: string; date: string }[] };

function MySchedule() {
  const fmt = useRegion();
  const { data } = useApi<Mine>("/api/scheduling/me");
  if (!data || (!data.shifts.length && !data.weekends.length)) return null;
  return (
    <Panel title="Your schedule" description="Published shifts for you, across your teams." actions={<Button asChild variant="ghost" size="sm"><Link href="/swaps?new=1"><ArrowLeftRight /> Ask to swap</Link></Button>}>
      <ul className="divide-y">
        {data.shifts.map(s => (
          <li key={`${s.rotaId}-${s.team}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
            <span><span className="font-medium">{fmt.range(s.startDate, s.endDate)}</span> <span className="text-muted-foreground">· {s.team}</span></span>
            <ShiftChip shift={s.shift} />
          </li>
        ))}
        {data.weekends.length > 0 && <li className="px-4 py-2.5 text-[13px] text-muted-foreground">Weekend cover: {data.weekends.map(w => fmt.day(w.date, "weekday")).join(", ")}</li>}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------- Roster views

function RosterBoard({ rota, shifts, onEdit }: { rota: RotaView; shifts: Shift[]; onEdit?: (memberId: string) => void }) {
  const columns = [...shifts.map(s => ({ shift: s as Shift | null, id: s.id })), { shift: null, id: "OFF" }];
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {columns.map(({ shift, id }) => {
        const people = rota.members.filter(m => (rota.assignments[m.id] ?? "OFF") === id);
        if (!shift && !people.length) return null;
        const under = shift && people.length < shift.minTeam;
        return (
          <div key={id} className="surface flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                  {shift ? <span className="h-2 w-2 rounded-full" style={{ background: shift.color }} /> : null}
                  {shift ? shift.name : "Off / on leave"}
                  {shift?.isExtreme && <Flame className="h-3.5 w-3.5 text-warning" />}
                </p>
                {shift && <p className="text-[12px] tabular text-muted-foreground">{shift.startTime}–{shift.endTime}</p>}
              </div>
              {shift && <span className={`pill tabular ${under ? "border-warning/30 bg-warning/10 text-warning" : "border-border bg-muted text-muted-foreground"}`}>{people.length} / {shift.minTeam}–{shift.maxTeam}</span>}
            </div>
            <ul className="flex-1 space-y-1 p-2">
              {people.map(m => (
                <li key={m.id}>
                  <button
                    disabled={!onEdit}
                    onClick={() => onEdit?.(m.id)}
                    className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[13px] enabled:hover:bg-muted"
                  >
                    <PersonAvatar name={m.name} size="xs" />
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    {m.fixedShiftId && <Tag>Fixed</Tag>}
                    {rota.manualOverrides.includes(m.id) && <Tag className="text-primary">Edited</Tag>}
                    {onEdit && <Pencil className="h-3 w-3 text-subtle opacity-0 group-hover:opacity-100" />}
                  </button>
                  {rota.comments[m.id] && <p className="ml-8 -mt-0.5 mb-1 text-[12px] text-muted-foreground">{rota.comments[m.id]}</p>}
                </li>
              ))}
              {!people.length && <li className="px-1.5 py-3 text-[12.5px] text-muted-foreground">Nobody assigned.</li>}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function RosterTable({ rota, shifts, onEdit }: { rota: RotaView; shifts: Shift[]; onEdit?: (memberId: string) => void }) {
  const fmt = useRegion();
  const shiftById = new Map(shifts.map(s => [s.id, s]));
  return (
    <div className="surface overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead className="border-b bg-muted/40">
          <tr><th className="table-head">Person</th><th className="table-head">Shift</th><th className="table-head">Weekend cover</th><th className="table-head">Note</th><th className="table-head w-10" /></tr>
        </thead>
        <tbody>
          {rota.members.map(m => {
            const s = rota.assignments[m.id] ? shiftById.get(rota.assignments[m.id]!) : null;
            const weekends = rota.weekend.filter(w => w.memberId === m.id);
            return (
              <tr key={m.id} className="table-row">
                <td className="table-cell"><div className="flex items-center gap-2"><PersonAvatar name={m.name} size="sm" /><div><p className="font-medium">{m.name}</p><p className="text-[12px] text-muted-foreground">{m.email}</p></div></div></td>
                <td className="table-cell"><div className="flex items-center gap-1.5"><ShiftChip shift={s} />{rota.manualOverrides.includes(m.id) && <Tag className="text-primary">Edited</Tag>}</div></td>
                <td className="table-cell text-muted-foreground">{weekends.length ? weekends.map(w => fmt.day(w.date, "short")).join(", ") : "—"}</td>
                <td className="table-cell max-w-[260px] truncate text-muted-foreground">{rota.comments[m.id] || "—"}</td>
                <td className="table-cell">{onEdit && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onEdit(m.id)} aria-label={`Edit ${m.name}`}><Pencil className="h-3.5 w-3.5" /></Button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Page

function RotaScreen() {
  const fmt = useRegion();
  const { toast } = useToast();
  const search = useSearchParams();
  const { data: session } = useSession();
  const isManager = ["ADMIN", "HR", "PM"].includes(session?.user?.role ?? "");
  const { sel, board, rota, activeId } = useScheduling();
  const [view, setView] = React.useState<"board" | "table">("board");
  const [dialog, setDialog] = React.useState<null | { type: "generate" } | { type: "edit"; memberId: string } | { type: "swap" } | { type: "explain" } | { type: "delete" }>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (search.get("generate") && board.data?.canManage) setDialog({ type: "generate" });
  }, [search, board.data?.canManage]);

  if (board.loading && !board.data) return <PageSkeleton />;
  const b = board.data;
  if (!b?.team) return <div className="space-y-5"><PageHeader title="Shift rota" description="Who works which shift, period by period." /><MySchedule /><NoTeams canCreate={isManager} /></div>;

  const r = rota.data;
  const manage = b.canManage;
  const refresh = () => { board.reload(); rota.reload(); };
  const publish = async () => {
    if (!r) return;
    setBusy(true);
    try {
      await api(`/api/scheduling/rotas/${r.id}/publish`, { method: "POST" });
      toast({ title: "Published", description: "The team was notified and connected calendars will update." });
      refresh();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not published", description: e.message });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!r) return;
    try {
      await api(`/api/scheduling/rotas/${r.id}`, { method: "DELETE" });
      toast({ title: "Rota deleted" });
      sel.set({ rota: null });
      setDialog(null);
      board.reload();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Not deleted", description: e.message });
    }
  };

  const covered = r ? Object.values(r.assignments).filter(Boolean).length : 0;
  const issues = r ? r.warnings.filter(w => w.code === "UNDERSTAFFED" || w.code === "OVERSTAFFED" || w.code === "UNASSIGNED").length : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shift rota"
        description={`${b.team.name} · ${b.members.length} people · ${b.shifts.length} shifts in rotation`}
        actions={
          <>
            <TeamPicker board={b} value={b.team.id} onChange={id => sel.set({ team: id, rota: null })} />
            <RotaPicker rotas={b.rotas} value={activeId} onChange={id => sel.set({ rota: id })} />
            {manage && <Button onClick={() => setDialog({ type: "generate" })} disabled={!b.shifts.length || !b.members.length}><CalendarPlus /> Generate</Button>}
          </>
        }
      />

      {!manage && <MySchedule />}

      {!r ? (
        rota.loading ? <PageSkeleton /> : (
          <div className="surface">
            <EmptyState
              icon={CalendarPlus}
              title="No rota yet"
              description={manage ? (b.shifts.length && b.members.length ? "Generate the first rota for this team. You can preview it before anyone sees it." : "Add people and shifts in Workforce setup first.") : "Your manager hasn’t published a rota for this team yet."}
              action={manage ? (b.shifts.length && b.members.length ? <Button onClick={() => setDialog({ type: "generate" })}><CalendarPlus /> Generate rota</Button> : <Button asChild variant="outline"><Link href="/admin">Open workforce setup</Link></Button>) : undefined}
            />
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold">{fmt.range(r.startDate, r.endDate)}</h2>
              <RotaStatus rota={r} />
              {r.swaps.length > 0 && <Tag>{r.swaps.length} swap{r.swaps.length > 1 ? "s" : ""}</Tag>}
            </div>
            <div className="flex items-center gap-2">
              <Segmented size="sm" value={view} onChange={setView} options={[{ value: "board", label: "By shift", icon: LayoutGrid }, { value: "table", label: "By person", icon: Rows3 }]} />
              {manage && r.status === "DRAFT" && <Button size="sm" onClick={publish} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Publish</Button>}
              {manage && <Button size="sm" variant="outline" onClick={() => setDialog({ type: "swap" })}><ArrowLeftRight /> Swap</Button>}
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="icon" variant="outline" className="h-7 w-7" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onClick={() => setDialog({ type: "explain" })}><AskIcon className="mr-2 h-4 w-4" /> Explain with AI</DropdownMenuItem>
                  <DropdownMenuItem asChild><a href={`/api/scheduling/rotas/${r.id}/export`}><Download className="mr-2 h-4 w-4" /> Download CSV</a></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href={`/weekend?team=${b.team.id}&rota=${r.id}`}><CalendarPlus className="mr-2 h-4 w-4" /> Weekend cover</Link></DropdownMenuItem>
                  {manage && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDialog({ type: "delete" })}><Trash2 className="mr-2 h-4 w-4" /> Delete rota</DropdownMenuItem></>}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <StatGrid>
            <Stat label="People working" value={covered} hint={`of ${r.members.length} on the roster`} />
            <Stat label="Coverage issues" value={issues} tone={issues ? "warn" : "ok"} hint={issues ? "See below" : "Every shift is within limits"} />
            <Stat label="Manual edits" value={r.manualOverrides.length} hint="Changed after generation" />
            <Stat label="Weekend dates" value={r.weekend.length} hint={r.weekend[0] ? `Next: ${fmt.day(r.weekend[0].date, "short")}` : "None in this period"} />
          </StatGrid>

          <WarningList warnings={r.warnings} />
          <GuardList notes={r.guard} />

          {view === "board"
            ? <RosterBoard rota={r} shifts={b.shifts} onEdit={manage ? id => setDialog({ type: "edit", memberId: id }) : undefined} />
            : <RosterTable rota={r} shifts={b.shifts} onEdit={manage ? id => setDialog({ type: "edit", memberId: id }) : undefined} />}
        </>
      )}

      {dialog?.type === "generate" && <GenerateDialog board={b} onClose={() => setDialog(null)} onCreated={id => { setDialog(null); sel.set({ rota: id }); board.reload(); }} />}
      {dialog?.type === "edit" && r && <EditAssignment rota={r} shifts={b.shifts} memberId={dialog.memberId} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); rota.reload(); }} />}
      {dialog?.type === "swap" && r && <SwapDialog rota={r} shifts={b.shifts} kind="SHIFT" onClose={() => setDialog(null)} onSaved={() => { setDialog(null); rota.reload(); }} />}
      {dialog?.type === "explain" && r && <ExplainPanel rotaId={r.id} onClose={() => setDialog(null)} />}
      <AlertDialog open={dialog?.type === "delete"} onOpenChange={o => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this rota?</AlertDialogTitle>
            <AlertDialogDescription>{r ? fmt.range(r.startDate, r.endDate) : ""} and its weekend cover and swap history are removed for everyone. Connected calendars get a cancellation. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete rota</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function RotaPage() {
  return <React.Suspense fallback={<PageSkeleton />}><RotaScreen /></React.Suspense>;
}
