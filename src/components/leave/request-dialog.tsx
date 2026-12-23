"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel } from "@/components/page";
import { FormError, messageOf } from "@/components/people-settings/parts";
import { useRegion } from "@/components/region";
import { api, useApi } from "@/components/use-api";
import { useToast } from "@/hooks/use-toast";
import { daysText, type Balance, type LeaveType } from "./types";

type Preview = { startDate: string; endDate: string; days: number; holidays: { date: string; name: string }[] };

export function RequestDialog({ balances, onClose, onSaved }: { balances: Balance[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { day, number, today } = useRegion();
  const types = useApi<LeaveType[]>("/api/leave/types");
  const [f, setF] = React.useState({ type: "", startDate: today(), endDate: today(), isHalfDay: false, reason: "" });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const type = types.data?.find(t => t.code === f.type) ?? types.data?.[0];
  const oneDay = f.startDate === f.endDate;
  const valid = !!f.startDate && !!f.endDate && f.startDate <= f.endDate;
  const preview = useApi<Preview>(valid ? `/api/leave/preview?startDate=${f.startDate}&endDate=${f.endDate}` : null);
  // An answer for dates picked a moment ago doesn't count.
  const known = valid && preview.data?.startDate === f.startDate && preview.data.endDate === f.endDate ? preview.data : null;
  const uses = known ? (f.isHalfDay && oneDay && known.days ? 0.5 : known.days) : null;
  // Balances on the page are for this year. Other years are checked when the request is sent.
  const balance = type?.paid && f.startDate.slice(0, 4) === today().slice(0, 4) ? balances.find(b => b.type === type.code) : undefined;
  const left = balance && uses !== null ? balance.available - balance.pending - uses : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!type) return;
    setSaving(true);
    setError(null);
    try {
      await api("/api/leave/requests", { method: "POST", json: { type: type.code, startDate: f.startDate, endDate: f.endDate, isHalfDay: f.isHalfDay && oneDay, reason: f.reason || null } });
      toast({ title: "Request sent", description: "You’ll be told when it’s decided." });
      onSaved();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <DialogHeader><DialogTitle>Request time off</DialogTitle><DialogDescription>Your days off and holidays aren’t counted.</DialogDescription></DialogHeader>
          {types.data?.length === 0 ? <p className="text-[13px] text-muted-foreground">No leave is set up for your country yet. Ask HR to add it.</p> : (
            <>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="lv-type">Kind of leave</FieldLabel>
                <Select value={type?.code ?? ""} onValueChange={v => setF({ ...f, type: v })} disabled={!types.data}>
                  <SelectTrigger id="lv-type"><SelectValue placeholder="Loading…" /></SelectTrigger>
                  <SelectContent>{types.data?.map(t => <SelectItem key={t.code} value={t.code}>{t.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5"><FieldLabel htmlFor="lv-from">First day</FieldLabel><Input id="lv-from" type="date" required value={f.startDate} onChange={e => setF({ ...f, startDate: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} /></div>
                <div className="min-w-0 space-y-1.5"><FieldLabel htmlFor="lv-to">Last day</FieldLabel><Input id="lv-to" type="date" required min={f.startDate} value={f.endDate} onChange={e => setF({ ...f, endDate: e.target.value })} /></div>
              </div>
              {oneDay && <label className="flex items-center justify-between gap-4 text-[13px]">Half day<Switch checked={f.isHalfDay} onCheckedChange={v => setF({ ...f, isHalfDay: v })} /></label>}
              <div className="space-y-1.5"><FieldLabel htmlFor="lv-reason">Reason (optional)</FieldLabel><Textarea id="lv-reason" rows={2} maxLength={1000} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /><p className="text-[12px] text-muted-foreground">Only you, your manager, HR and admins see this.</p></div>
              <div aria-live="polite" className="min-h-14 rounded-lg border bg-muted/40 px-3 py-2.5 text-[13px]">
                {preview.error && valid ? <span className="text-destructive">{preview.error.message}</span> : uses === null ? <span className="text-muted-foreground">{valid ? "Counting working days…" : "Choose your dates."}</span> : uses === 0 ? "You don’t work on these dates, so there’s nothing to book." : (
                  <>
                    <p>Uses <strong className="font-semibold">{daysText(uses, number)}</strong>{left !== null && <>. {left >= 0 ? `${daysText(left, number)} left after this.` : <span className="text-destructive">That’s {daysText(-left, number)} more than you have.</span>}</>}</p>
                    {known!.holidays.length > 0 && <p className="mt-0.5 text-[12px] text-muted-foreground">Not counted: {known!.holidays.map(h => `${h.name} (${day(h.date, "short")})`).join(", ")}</p>}
                  </>
                )}
              </div>
            </>
          )}
          <FormError>{error ?? types.error?.message}</FormError>
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !type || !uses}>{saving && <Loader2 className="animate-spin" />} Send request</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
