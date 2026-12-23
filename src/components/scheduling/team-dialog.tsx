"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/page";
import { api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { cn } from "@/lib/utils";
import type { Board, Team, TeamLimits } from "@/components/scheduling/shared";

const NONE = "__none";
const LIMIT_FIELDS: { key: Exclude<keyof TeamLimits, "block">; label: string; usual: number }[] = [
  { key: "weeklyHours", label: "Hours in a week, at most", usual: 48 },
  { key: "dailyHours", label: "Hours in a day, at most", usual: 12 },
  { key: "restHours", label: "Hours of rest between shifts", usual: 11 },
  { key: "nightsInARow", label: "Nights in a row, at most", usual: 4 },
];

/** Weekday toggles in the order the organization's week runs. */
export function DayToggles({ label, hint, value, onChange, disabled = [] }: { label: string; hint?: string; value: number[]; onChange: (days: number[]) => void; disabled?: number[] }) {
  const { region, weekdays } = useRegion();
  const short = weekdays("short"), long = weekdays("long");
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[12.5px] font-medium">{label}</legend>
      <div className="grid grid-cols-7 gap-1">
        {[0, 1, 2, 3, 4, 5, 6].map(i => (i + region.weekStart) % 7).map(d => {
          const on = value.includes(d);
          return (
            <button key={d} type="button" aria-pressed={on} aria-label={long[d]} disabled={disabled.includes(d)} onClick={() => onChange(on ? value.filter(x => x !== d) : [...value, d])}
              className={cn("h-9 truncate rounded-md border text-[12px] font-medium transition-colors disabled:opacity-35", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{short[d]}</button>
          );
        })}
      </div>
      {hint && <p className="text-[12px] text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}

/** Who leads a team, when it works, and the hours and rest it must respect. */
export function TeamDialog({ board, team, isPeopleAdmin, onClose, onSaved }: { board: Board; team?: Team; isPeopleAdmin: boolean; onClose: () => void; onSaved: (created?: string) => void }) {
  const { region } = useRegion();
  const [f, setF] = React.useState({
    name: team?.name ?? "", pmId: team?.pmId ?? NONE, timezone: team?.timezone ?? "",
    workDays: team?.workDays ?? region.workDays, coverDays: team?.coverDays ?? [] as number[],
    limits: Object.fromEntries(LIMIT_FIELDS.map(l => [l.key, team?.limits?.[l.key]?.toString() ?? ""])) as Record<string, string>,
    block: !!team?.limits?.block,
  });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const zones = React.useMemo(() => Intl.supportedValuesOf("timeZone"), []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const own = Object.fromEntries(Object.entries(f.limits).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)]));
    const limits = f.block || Object.keys(own).length ? { ...own, block: f.block } : null;
    const json = { name: f.name, pmId: f.pmId === NONE ? null : f.pmId, timezone: f.timezone || null, workDays: f.workDays, coverDays: f.coverDays, limits };
    try {
      const saved = team ? await api(`/api/scheduling/teams/${team.id}`, { method: "PATCH", json }) : await api("/api/scheduling/teams", { method: "POST", json });
      onSaved(team ? undefined : saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Not saved. Try again.");
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader><DialogTitle>{team ? `Edit ${team.name}` : "New team"}</DialogTitle><DialogDescription>A team has its own people, shifts and rotas. Its lead can manage all three.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="t-name">Name</FieldLabel><Input id="t-name" required maxLength={80} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
          <div className={cn("grid gap-4", isPeopleAdmin && "sm:grid-cols-2")}>
            {isPeopleAdmin && (
              <div className="space-y-1.5"><FieldLabel htmlFor="t-lead">Team lead</FieldLabel>
                <Select value={f.pmId} onValueChange={v => setF({ ...f, pmId: v })}>
                  <SelectTrigger id="t-lead"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>No lead</SelectItem>{board.managers.map(m => <SelectItem key={m.id} value={m.id}>{m.name ?? m.email}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5"><FieldLabel htmlFor="t-tz">Timezone</FieldLabel>
              <Input id="t-tz" list="t-zones" value={f.timezone} onChange={e => setF({ ...f, timezone: e.target.value.trim() })} placeholder={region.timezone} />
              <datalist id="t-zones">{zones.map(z => <option key={z} value={z} />)}</datalist>
              <p className="text-[12px] text-muted-foreground">Shift times are on this clock. Empty means the organization’s.</p>
            </div>
          </div>
          <DayToggles label="Working days" value={f.workDays} onChange={workDays => setF({ ...f, workDays, coverDays: f.coverDays.filter(d => !workDays.includes(d)) })} hint={team ? "Applies to rotas you make from now on." : undefined} />
          <DayToggles label="Days off that one person covers in turn" value={f.coverDays} disabled={f.workDays} onChange={coverDays => setF({ ...f, coverDays })} />
          <fieldset className="space-y-3 rounded-lg border p-4">
            <legend className="px-1 text-[12.5px] font-medium">Hours and rest</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {LIMIT_FIELDS.map(l => <div key={l.key} className="space-y-1.5"><FieldLabel htmlFor={`t-${l.key}`}>{l.label}</FieldLabel><Input id={`t-${l.key}`} type="number" min={l.key === "restHours" ? 0 : 1} step={l.key === "nightsInARow" ? 1 : 0.5} inputMode="decimal" value={f.limits[l.key]} placeholder={String(l.usual)} onChange={e => setF({ ...f, limits: { ...f.limits, [l.key]: e.target.value } })} /></div>)}
            </div>
            <label className="flex items-center justify-between gap-4 text-[13px]"><span>Don’t publish a rota that breaks these<span className="block text-[12px] text-muted-foreground">Off: the rota shows a warning and can still be published.</span></span><Switch checked={f.block} onCheckedChange={block => setF({ ...f, block })} /></label>
            <p className="text-[12px] text-muted-foreground">Legal limits differ by country, contract and age. Set the ones that apply to this team.</p>
          </fieldset>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.workDays.length}>{saving && <Loader2 className="animate-spin" />} {team ? "Save team" : "Create team"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
