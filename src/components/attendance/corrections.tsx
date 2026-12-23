"use client";

import * as React from "react";
import { Check, ClipboardList, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, FieldLabel, Panel, PersonAvatar, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { ShowMore, type usePaged } from "@/components/paged";
import { api } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { CORRECTIONS, clockAt, correctionLabel, hoursText, type Correction, type CorrectionType, type Week, type WeekDay } from "./types";

type Corrections = ReturnType<typeof usePaged<Correction>>;
export type CorrectionDraft = { day?: WeekDay; type?: CorrectionType };

/** Asks for a correction. The day and time are on the person's own clock; the server turns them into a moment. */
export function CorrectionDialog({ week, draft, onClose, onSaved }: { week: Week; draft: CorrectionDraft; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const suggested = (type: CorrectionType) => {
    const shift = draft.day?.shift;
    if (type === "CLOCK_OUT") return shift ? clockAt(shift.end, week.timezone) : "";
    return shift ? clockAt(shift.start, week.timezone) : type === "FULL_DAY" ? "09:00" : "";
  };
  const start = draft.type ?? "FULL_DAY";
  const [f, setF] = React.useState({ type: start, date: draft.day?.day ?? week.today, time: suggested(start), reason: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/attendance/requests", { method: "POST", json: f });
      toast({ title: "Correction sent for approval" });
      onSaved();
    } catch (err: any) { setError(err.message); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>Ask for a correction</DialogTitle><DialogDescription>Your hours change once your manager or HR approves it.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="fix-type">What needs correcting</FieldLabel>
            <Select value={f.type} onValueChange={v => setF({ ...f, type: v as CorrectionType, time: suggested(v as CorrectionType) })}><SelectTrigger id="fix-type"><SelectValue /></SelectTrigger>
              <SelectContent>{CORRECTIONS.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><FieldLabel htmlFor="fix-date">Day</FieldLabel><Input id="fix-date" type="date" required max={week.today} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="fix-time">{f.type === "CLOCK_OUT" ? "You finished at" : "You started at"}</FieldLabel><Input id="fix-time" type="time" required value={f.time} onChange={e => setF({ ...f, time: e.target.value })} /></div>
          </div>
          <p className="text-[12px] text-muted-foreground">{f.type === "FULL_DAY" ? `Adds ${hoursText(week.dailyMinutes)} from that time. ` : f.type === "CLOCK_OUT" ? "If you worked past midnight, choose the day you finished. " : ""}Time in {week.timezone.replace(/_/g, " ")}.</p>
          <div className="space-y-1.5"><FieldLabel htmlFor="fix-reason">Reason</FieldLabel><Textarea id="fix-reason" required minLength={3} maxLength={1000} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /></div>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} Send for approval</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MyCorrections({ list, onNew }: { list: Corrections; onNew: () => void }) {
  const rows = list.items;
  const { moment } = useRegion();
  return (
    <Panel title="Your corrections" actions={<Button size="sm" onClick={onNew}><Plus /> Ask for a correction</Button>}>
      {rows.length === 0 ? <EmptyState icon={ClipboardList} title="No corrections" description="If you forgot to clock in or out, ask for the time to be corrected." /> : (
        <ul className="divide-y">
          {rows.map(r => (
            <li key={r.id} className="flex items-start justify-between gap-4 px-4 py-3 text-[13px]">
              <div className="min-w-0"><p className="font-medium">{correctionLabel(r.type)}, {moment(r.date, "dateTime", r.timezone)}</p><p className="break-words text-muted-foreground">{r.reason}</p></div>
              <div className="shrink-0 text-right"><StatusPill status={r.status} />{r.approver && <p className="mt-1 text-[12px] text-muted-foreground">by {r.approver.name}</p>}</div>
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </Panel>
  );
}

/** Corrections waiting for the viewer. Two people deciding at once: the second is told it is already decided. */
export function CorrectionQueue({ list, onDecided }: { list: Corrections; onDecided: () => void }) {
  const rows = list.items;
  const { toast } = useToast();
  const { moment } = useRegion();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<{ id: string; message: string } | null>(null);
  const decide = async (r: Correction, status: "APPROVED" | "REJECTED") => {
    setBusy(r.id);
    setFailed(null);
    try {
      await api("/api/attendance/requests", { method: "PATCH", json: { id: r.id, status } });
      toast({ title: status === "APPROVED" ? "Correction approved" : "Correction rejected" });
      onDecided();
    } catch (e: any) { setFailed({ id: r.id, message: e.message }); if (e.status === 409) onDecided(); } finally { setBusy(null); }
  };
  return (
    <Panel title="Waiting for you">
      {rows.length === 0 ? <EmptyState icon={Check} title="Nothing to approve" description="Corrections from people you manage show up here." /> : (
        <ul className="divide-y">
          {rows.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 text-[13px]">
              <PersonAvatar name={r.user.name} image={r.user.image} />
              <div className="min-w-0 flex-1 basis-56"><p className="font-medium">{r.user.name}</p><p className="text-muted-foreground">{correctionLabel(r.type)}, {moment(r.date, "dateTime", r.timezone)} their time</p><p className="break-words text-muted-foreground">{r.reason}</p></div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => decide(r, "REJECTED")}><X /> Reject</Button>
                <Button size="sm" disabled={busy === r.id} onClick={() => decide(r, "APPROVED")}>{busy === r.id ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button>
              </div>
              {failed?.id === r.id && <p role="alert" className="basis-full text-destructive">{failed.message}</p>}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </Panel>
  );
}
