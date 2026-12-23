"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowDown, ArrowUp, Building, CalendarOff, Clock, Flame, Link2, Loader2, Pencil, Plus, Shield, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, PageTabs, Panel, PersonAvatar, StatusPill, Tag, Toolbar } from "@/components/page";
import { ShowMore, usePaged, useSettled } from "@/components/paged";
import { api, useApi } from "@/components/use-api";
import { ShiftChip, TeamPicker, useSchedulingSelection, type Board, type Member, type Shift } from "@/components/scheduling/shared";
import { AttendanceSettingsForm } from "@/components/attendance/settings-form";
import type { AttendanceSettings } from "@/components/attendance/types";
import { useRegion } from "@/components/region";
import { TeamDialog } from "@/components/scheduling/team-dialog";

const NONE = "__none";

function useMutation() {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const run = async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast({ title: success });
      return true;
    } catch (e: any) {
      toast({ variant: "destructive", title: "That didn’t work", description: e.message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function Confirm({ title, body, action, onConfirm, onClose }: { title: string; body: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <AlertDialog open onOpenChange={o => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{body}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={onConfirm} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{action}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------- People

function MemberDialog({ board, member, onClose, onSaved }: { board: Board; member?: Member; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useMutation();
  const [form, setForm] = React.useState({ name: member?.name ?? "", email: member?.email ?? "", teamId: member?.teamId ?? board.team?.id ?? "", fixedShiftId: member?.fixedShiftId ?? NONE });
  const shifts = board.shifts.filter(s => s.teamId === form.teamId);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...form, fixedShiftId: form.fixedShiftId === NONE ? null : form.fixedShiftId };
    const ok = await run(() => member ? api(`/api/scheduling/members/${member.id}`, { method: "PATCH", json: body }) : api("/api/scheduling/members", { method: "POST", json: body }), member ? "Person updated" : "Person added");
    if (ok) onSaved();
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle>{member ? `Edit ${member.name}` : "Add a person to the rota"}</DialogTitle><DialogDescription>People are linked to their login automatically when the email matches.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="m-name">Name</FieldLabel><Input id="m-name" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="m-email">Work email</FieldLabel><Input id="m-email" type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel>Team</FieldLabel>
              <Select value={form.teamId} onValueChange={v => setForm({ ...form, teamId: v, fixedShiftId: NONE })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{board.teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><FieldLabel>Fixed shift</FieldLabel>
              <Select value={form.fixedShiftId} onValueChange={v => setForm({ ...form, fixedShiftId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Rotates (no fixed shift)</SelectItem>{shifts.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PeopleTab({ board, reload }: { board: Board; reload: () => void }) {
  const { run } = useMutation();
  const [editing, setEditing] = React.useState<Member | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Member | null>(null);
  const [q, setQ] = React.useState("");
  const shiftById = new Map(board.shifts.map(s => [s.id, s]));
  const rows = board.members.filter(m => `${m.name} ${m.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="surface">
      <Toolbar actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add person</Button>}>
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter people" className="h-7 w-56" />
        <span className="text-[12.5px] text-muted-foreground">{board.members.length} on {board.team?.name}</span>
      </Toolbar>
      {rows.length === 0 ? <EmptyState icon={Users} title="No people yet" description="Add the people who work this team’s shifts." /> : (
        <table className="w-full text-[13px]">
          <thead className="border-b bg-muted/40"><tr><th className="table-head">Person</th><th className="table-head">Shift</th><th className="table-head">Login</th><th className="table-head w-20" /></tr></thead>
          <tbody>
            {rows.map(m => (
              <tr key={m.id} className="table-row">
                <td className="table-cell"><div className="flex items-center gap-2"><PersonAvatar name={m.name} size="sm" /><div><p className="font-medium">{m.name}</p><p className="text-[12px] text-muted-foreground">{m.email}</p></div></div></td>
                <td className="table-cell">{m.fixedShiftId ? <span className="flex items-center gap-1.5"><ShiftChip compact shift={shiftById.get(m.fixedShiftId)} /><Tag>Fixed</Tag></span> : <span className="text-muted-foreground">Rotates</span>}</td>
                <td className="table-cell">{m.userId ? <StatusPill status="ACTIVE" label="Linked" /> : <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground"><Link2 className="h-3 w-3" /> No account yet</span>}</td>
                <td className="table-cell">
                  <div className="flex justify-end gap-0.5">
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${m.name}`} onClick={() => setEditing(m)}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove ${m.name}`} onClick={() => setRemoving(m)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <MemberDialog board={board} member={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && <Confirm title={`Remove ${removing.name}?`} body="They leave the rota and future rotas. Past rotas keep their history." action="Remove" onClose={() => setRemoving(null)} onConfirm={async () => { if (await run(() => api(`/api/scheduling/members/${removing.id}`, { method: "DELETE" }), "Removed")) { setRemoving(null); reload(); } }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Teams

function TeamsTab({ board, reload, onCreated, isPeopleAdmin }: { board: Board; reload: () => void; onCreated: (id: string) => void; isPeopleAdmin: boolean }) {
  const { run } = useMutation();
  const { weekdays, region } = useRegion();
  const names = weekdays();
  const daysOf = (days: number[]) => [0, 1, 2, 3, 4, 5, 6].map(i => (i + region.weekStart) % 7).filter(d => days.includes(d)).map(d => names[d]).join(" ");
  const [dialog, setDialog] = React.useState<Board["teams"][number] | "new" | null>(null);
  const [removing, setRemoving] = React.useState<{ id: string; name: string } | null>(null);
  const pmName = (id: string | null) => board.managers.find(m => m.id === id)?.name ?? (id ? "Unknown" : "—");
  return (
    <div className="surface">
      <Toolbar actions={<Button size="sm" onClick={() => setDialog("new")}><Plus /> New team</Button>}><span className="text-[12.5px] text-muted-foreground">{board.teams.length} teams you can manage or see</span></Toolbar>
      <table className="w-full text-[13px]">
        <thead className="border-b bg-muted/40"><tr><th className="table-head">Team</th><th className="table-head">Led by</th><th className="table-head hidden md:table-cell">Works</th><th className="table-head hidden md:table-cell">Clock</th><th className="table-head w-20" /></tr></thead>
        <tbody>
          {board.teams.map(t => (
            <tr key={t.id} className="table-row">
              <td className="table-cell font-medium">{t.name}</td>
              <td className="table-cell">{t.pmId ? <span className="flex items-center gap-2"><PersonAvatar name={pmName(t.pmId)} size="xs" />{pmName(t.pmId)}</span> : <span className="text-muted-foreground">No lead</span>}</td>
              <td className="table-cell hidden text-muted-foreground md:table-cell">{daysOf(t.workDays)}</td>
              <td className="table-cell hidden text-muted-foreground md:table-cell">{(t.timezone ?? region.timezone).replace(/_/g, " ")}</td>
              <td className="table-cell"><div className="flex justify-end gap-0.5">
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${t.name}`} onClick={() => setDialog(t)}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Delete ${t.name}`} onClick={() => setRemoving(t)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
      {dialog && <TeamDialog board={board} team={dialog === "new" ? undefined : dialog} isPeopleAdmin={isPeopleAdmin} onClose={() => setDialog(null)} onSaved={id => { setDialog(null); if (id) onCreated(id); else reload(); }} />}
      {removing && <Confirm title={`Delete ${removing.name}?`} body="Its shifts and every rota are deleted. People stay in the directory without a team. This can’t be undone." action="Delete team" onClose={() => setRemoving(null)} onConfirm={async () => { if (await run(() => api(`/api/scheduling/teams/${removing.id}`, { method: "DELETE" }), "Team deleted")) { setRemoving(null); reload(); } }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Shifts

const COLORS = ["#4f46e5", "#0891b2", "#d97706", "#db2777", "#059669", "#7c3aed", "#dc2626", "#2563eb"];

function ShiftDialog({ teamId, shift, onClose, onSaved }: { teamId: string; shift?: Shift; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useMutation();
  const [f, setF] = React.useState({ name: shift?.name ?? "", startTime: shift?.startTime ?? "09:00", endTime: shift?.endTime ?? "18:00", isExtreme: shift?.isExtreme ?? false, minTeam: String(shift?.minTeam ?? 1), maxTeam: String(shift?.maxTeam ?? 3), color: shift?.color?.startsWith("#") ? shift.color : COLORS[0] });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...f, minTeam: Number(f.minTeam), maxTeam: Number(f.maxTeam) };
    if (await run(() => shift ? api(`/api/scheduling/shifts/${shift.id}`, { method: "PATCH", json: body }) : api(`/api/scheduling/teams/${teamId}/shifts`, { method: "POST", json: body }), shift ? "Shift updated" : "Shift added")) onSaved();
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle>{shift ? `Edit ${shift.name}` : "New shift"}</DialogTitle><DialogDescription>People move through shifts in the order shown on the list.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="s-name">Name</FieldLabel><Input id="s-name" required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Morning" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><FieldLabel htmlFor="s-start">Starts</FieldLabel><Input id="s-start" type="time" required value={f.startTime} onChange={e => setF({ ...f, startTime: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="s-end">Ends</FieldLabel><Input id="s-end" type="time" required value={f.endTime} onChange={e => setF({ ...f, endTime: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="s-min">Minimum people</FieldLabel><Input id="s-min" type="number" min={0} required value={f.minTeam} onChange={e => setF({ ...f, minTeam: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="s-max">Maximum people</FieldLabel><Input id="s-max" type="number" min={0} required value={f.maxTeam} onChange={e => setF({ ...f, maxTeam: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel>Colour</FieldLabel>
            <div className="flex gap-1.5">{COLORS.map(c => <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setF({ ...f, color: c })} className={`h-6 w-6 rounded-full ring-offset-2 ring-offset-background ${f.color === c ? "ring-2 ring-foreground" : ""}`} style={{ background: c }} />)}</div>
          </div>
          <label className="flex items-start justify-between gap-4 rounded-md border p-3">
            <span><span className="flex items-center gap-1.5 text-[13px] font-medium"><Flame className="h-3.5 w-3.5 text-warning" /> Extreme shift</span><span className="text-[12.5px] text-muted-foreground">Night or other hard shift. Nobody gets two in a row, and nobody stays on it more than one period.</span></span>
            <Switch checked={f.isExtreme} onCheckedChange={v => setF({ ...f, isExtreme: v })} />
          </label>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ShiftsTab({ board, reload }: { board: Board; reload: () => void }) {
  const { run } = useMutation();
  const [editing, setEditing] = React.useState<Shift | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Shift | null>(null);
  const shifts = [...board.shifts].sort((a, b) => a.sequence - b.sequence);
  const move = (i: number, d: -1 | 1) => {
    const order = shifts.map(s => s.id);
    [order[i], order[i + d]] = [order[i + d], order[i]];
    run(() => api(`/api/scheduling/teams/${board.team!.id}/shifts`, { method: "PUT", json: { order } })).then(ok => { if (ok) reload(); });
  };
  const minTotal = shifts.reduce((s, x) => s + x.minTeam, 0);
  const flexible = board.members.filter(m => !m.fixedShiftId).length;
  return (
    <div className="surface">
      <Toolbar actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> New shift</Button>}>
        <span className={`text-[12.5px] ${flexible < minTotal ? "text-warning" : "text-muted-foreground"}`}>Shifts need at least {minTotal} people; {flexible} people rotate.</span>
      </Toolbar>
      {shifts.length === 0 ? <EmptyState icon={Clock} title="No shifts yet" description="Add the shifts this team works, in the order people rotate through them." /> : (
        <ol className="divide-y">
          {shifts.map((s, i) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-5 text-center text-[12px] tabular text-subtle">{i + 1}</span>
              <span className="h-8 w-1 rounded-full" style={{ background: s.color }} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[13.5px] font-medium">{s.name}{s.isExtreme && <Tag className="text-warning"><Flame className="h-3 w-3" /> Extreme</Tag>}</p>
                <p className="text-[12.5px] tabular text-muted-foreground">{s.startTime}–{s.endTime} · {s.minTeam}–{s.maxTeam} people</p>
              </div>
              <div className="flex gap-0.5">
                <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === shifts.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setRemoving(s)} aria-label={`Delete ${s.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {editing && <ShiftDialog teamId={board.team!.id} shift={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {removing && <Confirm title={`Delete ${removing.name}?`} body="Past rotas keep it in their history. Anyone with it as a fixed shift must be changed first." action="Delete shift" onClose={() => setRemoving(null)} onConfirm={async () => { if (await run(() => api(`/api/scheduling/shifts/${removing.id}`, { method: "DELETE" }), "Shift deleted")) { setRemoving(null); reload(); } }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Time off

function TimeOffTab({ board, reload }: { board: Board; reload: () => void }) {
  const fmt = useRegion();
  const { busy, run } = useMutation();
  const [f, setF] = React.useState({ memberId: "", startDate: "", endDate: "", type: "Training" });
  const name = (id: string) => board.members.find(m => m.id === id)?.name ?? "—";
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => api("/api/scheduling/unavailability", { method: "POST", json: f }), "Time off added")) { setF({ ...f, startDate: "", endDate: "" }); reload(); }
  };
  const list = [...board.unavailability].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Panel title="Unavailable" description="Approved leave requests appear here automatically. Add rota-only blocks for people without a login, training or travel.">
        {list.length === 0 ? <EmptyState icon={CalendarOff} title="Nobody is unavailable" /> : (
          <ul className="divide-y">
            {list.map(u => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <PersonAvatar name={name(u.memberId)} size="xs" />
                <span className="min-w-0 flex-1"><span className="font-medium">{name(u.memberId)}</span> <span className="text-muted-foreground">· {fmt.day(u.startDate, "short")} – {fmt.day(u.endDate, "medium")} · {u.type.toLowerCase()}</span></span>
                {u.source === "LEAVE_REQUEST" ? <Tag>From leave</Tag> : <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove" onClick={() => run(() => api(`/api/scheduling/unavailability/${u.id}`, { method: "DELETE" }), "Removed").then(ok => { if (ok) reload(); })}><Trash2 className="h-3.5 w-3.5" /></Button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Add a block">
        <form onSubmit={add} className="space-y-3 p-4">
          <div className="space-y-1.5"><FieldLabel>Person</FieldLabel>
            <Select value={f.memberId} onValueChange={v => setF({ ...f, memberId: v })}><SelectTrigger><SelectValue placeholder="Pick a person" /></SelectTrigger><SelectContent>{board.members.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><FieldLabel htmlFor="u-s">From</FieldLabel><Input id="u-s" type="date" required value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="u-e">To</FieldLabel><Input id="u-e" type="date" required value={f.endDate} onChange={e => setF({ ...f, endDate: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><FieldLabel>Reason</FieldLabel>
            <Select value={f.type} onValueChange={v => setF({ ...f, type: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["Training", "Travel", "Leave", "Sick", "Other"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select>
          </div>
          <Button type="submit" className="w-full" disabled={!f.memberId || busy}>{busy && <Loader2 className="animate-spin" />} Add</Button>
        </form>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- Roles

type Person = { id: string; name: string | null; email: string | null; role: string; isActive: boolean; image?: string | null };
const ROLES = [
  { value: "ADMIN", label: "Admin", hint: "Everything, including plans and integrations" },
  { value: "HR", label: "HR", hint: "People, payroll, leave and all teams" },
  { value: "PM", label: "Team lead", hint: "Their teams’ rotas and approvals" },
  { value: "DEV", label: "Engineer", hint: "Employee access plus projects" },
  { value: "USER", label: "Employee", hint: "Their own data" },
];

function RolesTab() {
  const { data: session } = useSession();
  const [q, setQ] = React.useState("");
  const words = useSettled(q.trim());
  const people = usePaged<Person>(`/api/employees?${new URLSearchParams(words ? { q: words } : {})}`);
  const { run } = useMutation();
  if (!people.page && !people.error) return <PageSkeleton />;
  const isAdmin = session?.user?.role === "ADMIN";
  const rows = people.items;
  return (
    <div className="surface">
      <Toolbar><Input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter people" className="h-7 w-56" /><span className="text-[12.5px] text-muted-foreground">Only admins can grant the Admin role.</span></Toolbar>
      <table className="w-full text-[13px]">
        <thead className="border-b bg-muted/40"><tr><th className="table-head">Person</th><th className="table-head">Status</th><th className="table-head w-[260px]">Role</th></tr></thead>
        <tbody>
          {rows.map(p => (
            <tr key={p.id} className="table-row">
              <td className="table-cell"><div className="flex items-center gap-2"><PersonAvatar name={p.name ?? p.email} image={p.image} size="sm" /><div><p className="font-medium">{p.name ?? "—"}</p><p className="text-[12px] text-muted-foreground">{p.email}</p></div></div></td>
              <td className="table-cell"><StatusPill status={p.isActive ? "ACTIVE" : "OFFLINE"} label={p.isActive ? "Active" : "Inactive"} /></td>
              <td className="table-cell">
                <Select value={p.role} disabled={p.id === session?.user?.id || (!isAdmin && p.role === "ADMIN")} onValueChange={v => run(() => api(`/api/employees/${p.id}`, { method: "PATCH", json: { role: v } }), "Role updated").then(ok => { if (ok) people.reload(); })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{ROLES.filter(r => isAdmin || r.value !== "ADMIN").map(r => <SelectItem key={r.value} value={r.value}><span className="flex flex-col"><span>{r.label}</span><span className="text-[11.5px] text-muted-foreground">{r.hint}</span></span></SelectItem>)}</SelectContent>
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {people.error ? <p role="alert" className="px-4 py-3 text-[13px] text-destructive">{people.error.message}</p> : rows.length === 0 && <p className="px-4 py-3 text-[13px] text-muted-foreground">Nobody matches.</p>}
      <ShowMore list={people} />
    </div>
  );
}

// ---------------------------------------------------------------- Attendance policy

function AttendanceTab() {
  const policy = useApi<AttendanceSettings>("/api/attendance/settings");
  return policy.data ? <AttendanceSettingsForm settings={policy.data} onSaved={policy.reload} /> : <PageSkeleton />;
}

// ---------------------------------------------------------------- Page

type Tab = "people" | "teams" | "shifts" | "timeoff" | "roles" | "attendance";

function AdminScreen() {
  const search = useSearchParams();
  const { data: session } = useSession();
  const role = session?.user?.role ?? "USER";
  const isPeopleAdmin = role === "ADMIN" || role === "HR";
  const sel = useSchedulingSelection();
  const board = useApi<Board>(`/api/scheduling/board${sel.teamId ? `?teamId=${sel.teamId}` : ""}`);
  const [tab, setTab] = React.useState<Tab>((search.get("tab") as Tab) || "people");

  if (!["ADMIN", "HR", "PM"].includes(role)) {
    return <div className="surface"><EmptyState icon={Shield} title="Managers only" description="Ask HR or your team lead to change teams, shifts or roles." /></div>;
  }
  if (board.loading && !board.data) return <PageSkeleton />;
  const b = board.data!;
  const teamTabs: Tab[] = ["people", "shifts", "timeoff"];
  const tabs = [
    { value: "people" as Tab, label: "People", count: b.members.length },
    { value: "shifts" as Tab, label: "Shifts", count: b.shifts.length },
    { value: "timeoff" as Tab, label: "Time off" },
    { value: "teams" as Tab, label: "Teams", count: b.teams.length },
    ...(isPeopleAdmin ? [{ value: "roles" as Tab, label: "Roles" }, { value: "attendance" as Tab, label: "Attendance policy" }] : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Workforce setup"
        description="Teams, the people on them, the shifts they rotate through, and the rules everyone works under."
        actions={teamTabs.includes(tab) && b.team ? <TeamPicker board={b} value={b.team.id} onChange={id => sel.set({ team: id })} /> : undefined}
      />
      <PageTabs value={tab} onChange={setTab} tabs={tabs} />
      {teamTabs.includes(tab) && !b.team ? (
        <div className="surface"><EmptyState icon={Building} title="Create a team first" description="Teams hold people, shifts and rotas." action={<Button onClick={() => setTab("teams")}><Plus /> New team</Button>} /></div>
      ) : tab === "people" ? <PeopleTab board={b} reload={board.reload} />
        : tab === "shifts" ? <ShiftsTab board={b} reload={board.reload} />
        : tab === "timeoff" ? <TimeOffTab board={b} reload={board.reload} />
        : tab === "teams" ? <TeamsTab board={b} reload={board.reload} isPeopleAdmin={isPeopleAdmin} onCreated={id => { sel.set({ team: id }); setTab("people"); }} />
        : tab === "roles" ? <RolesTab />
        : <AttendanceTab />}
    </div>
  );
}

export default function AdminPage() {
  return <React.Suspense fallback={<PageSkeleton />}><AdminScreen /></React.Suspense>;
}
