"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CalendarDays, Flame, HeartPulse, Users } from "lucide-react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Callout, EmptyState, StatusPill } from "@/components/page";
import { useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { cn } from "@/lib/utils";

// ---------- Types mirrored from the scheduling API ----------

export type TeamLimits = { weeklyHours?: number; dailyHours?: number; restHours?: number; nightsInARow?: number; block?: boolean };
export type Team = { id: string; name: string; pmId: string | null; timezone: string | null; workDays: number[]; coverDays: number[]; limits: TeamLimits | null };
export type Member = { id: string; name: string; email: string; teamId: string | null; fixedShiftId: string | null; userId: string | null };
export type Shift = { id: string; name: string; startTime: string; endTime: string; color: string; sequence: number; isExtreme: boolean; minTeam: number; maxTeam: number; teamId: string };
export type RotaSummary = { id: string; startDate: string; endDate: string; status: "DRAFT" | "PUBLISHED"; publishedAt: string | null; createdAt: string };
export type Unavailability = { id: string; memberId: string; startDate: string; endDate: string; type: string; source: "ROTA" | "LEAVE_REQUEST" };
export type Board = {
  teams: Team[];
  team: Team | null;
  canManage: boolean;
  members: Member[];
  shifts: Shift[];
  rotas: RotaSummary[];
  unavailability: Unavailability[];
  managers: { id: string; name: string | null; email: string | null }[];
};
export type Warning =
  | { code: "UNDERSTAFFED"; shiftId: string; shiftName: string; assigned: number; required: number }
  | { code: "OVERSTAFFED"; shiftId: string; shiftName: string; assigned: number; max: number }
  | { code: "UNASSIGNED"; memberId: string; memberName: string }
  | { code: "EXTREME_BACK_TO_BACK"; memberId: string; memberName: string; shiftName: string }
  | { code: "ON_LEAVE"; memberId: string; memberName: string };
export type SwapLog = { memberId1: string; memberId2: string; neutralized: boolean; at?: string; byId?: string; requestId?: string };
export type RotaView = {
  id: string;
  teamId: string;
  version: number;
  status: "DRAFT" | "PUBLISHED";
  startDate: string;
  endDate: string;
  workDays: number[];
  coverDays: number[];
  publishedAt: string | null;
  members: { id: string; name: string; email: string; userId: string | null; fixedShiftId: string | null }[];
  assignments: Record<string, string | null>;
  manualOverrides: string[];
  swaps: SwapLog[];
  weekendSwaps: SwapLog[];
  comments: Record<string, string>;
  adhoc: Record<string, Record<string, boolean>>;
  weeks: { index: number; start: string; end: string }[];
  weekend: { id: string; date: string; memberId: string }[];
  warnings: Warning[];
  guard: GuardNote[];
  canManage: boolean;
};
export type GuardNote = { memberId: string; memberName: string; code: string; text: string };

export function describeWarning(w: Warning) {
  switch (w.code) {
    case "UNDERSTAFFED": return `${w.shiftName} has ${w.assigned} of the ${w.required} people it needs.`;
    case "OVERSTAFFED": return `${w.shiftName} has ${w.assigned} people, over its maximum of ${w.max}.`;
    case "UNASSIGNED": return `${w.memberName} could not be placed: every shift is full.`;
    case "EXTREME_BACK_TO_BACK": return `${w.memberName} is on ${w.shiftName} right after an extreme shift.`;
    case "ON_LEAVE": return `${w.memberName} is on leave at the start of the period.`;
  }
}

// ---------- URL-backed selection: ?team= and ?rota= survive reloads and are shareable ----------

export function useSchedulingSelection() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const teamId = params.get("team");
  const rotaId = params.get("rota");
  const set = React.useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    if (patch.team) try { localStorage.setItem("deltapro.team", patch.team); } catch { }
  }, [params, pathname, router]);
  const stored = typeof window !== "undefined" ? (() => { try { return localStorage.getItem("deltapro.team"); } catch { return null; } })() : null;
  return { teamId: teamId ?? stored, rotaId, set };
}

/** Loads the board for the selected team and the selected (or latest) rota. */
export function useScheduling() {
  const fmt = useRegion();
  const sel = useSchedulingSelection();
  const board = useApi<Board>(`/api/scheduling/board${sel.teamId ? `?teamId=${sel.teamId}` : ""}`);
  const rotas = board.data?.rotas ?? [];
  const activeId = sel.rotaId && rotas.some(r => r.id === sel.rotaId) ? sel.rotaId : rotas.find(r => r.status === "PUBLISHED" && r.startDate <= fmt.today() && r.endDate >= fmt.today())?.id ?? rotas[0]?.id ?? null;
  const rota = useApi<RotaView>(activeId ? `/api/scheduling/rotas/${activeId}` : null);
  return { sel, board, rota, activeId };
}

// ---------- Pickers ----------

export function TeamPicker({ board, value, onChange }: { board: Board | null; value: string | null; onChange: (id: string) => void }) {
  if (!board || board.teams.length <= 1) return board?.team ? <span className="flex h-8 items-center gap-2 whitespace-nowrap rounded-md border bg-background px-2.5 text-[13px]"><Users className="h-3.5 w-3.5 text-muted-foreground" />{board.team.name}</span> : null;
  return (
    <Select value={value ?? board.team?.id ?? undefined} onValueChange={onChange}>
      <SelectTrigger className="w-[200px]"><Users className="h-3.5 w-3.5 text-muted-foreground" /><SelectValue placeholder="Team" /></SelectTrigger>
      <SelectContent>{board.teams.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function RotaPicker({ rotas, value, onChange }: { rotas: RotaSummary[]; value: string | null; onChange: (id: string) => void }) {
  const fmt = useRegion();
  if (!rotas.length) return null;
  const t = fmt.today();
  const groups = [
    { label: "Current and upcoming", items: rotas.filter(r => r.endDate >= t) },
    { label: "Past", items: rotas.filter(r => r.endDate < t) },
  ].filter(g => g.items.length);
  return (
    <Select value={value ?? undefined} onValueChange={onChange}>
      <SelectTrigger className="w-[260px]"><CalendarDays className="h-3.5 w-3.5 text-muted-foreground" /><SelectValue placeholder="Pick a rota" /></SelectTrigger>
      <SelectContent>
        {groups.map(g => (
          <SelectGroup key={g.label}>
            <SelectLabel className="text-[11.5px] font-medium text-muted-foreground">{g.label}</SelectLabel>
            {g.items.map(r => (
              <SelectItem key={r.id} value={r.id}>
                <span className="flex items-center gap-2">{fmt.range(r.startDate, r.endDate)}{r.status === "DRAFT" && <span className="text-[11px] text-warning">Draft</span>}</span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------- Display pieces ----------

export function ShiftChip({ shift, className, compact }: { shift?: Pick<Shift, "name" | "color" | "isExtreme" | "startTime" | "endTime"> | null; className?: string; compact?: boolean }) {
  if (!shift) return <span className={cn("pill border-dashed border-border bg-transparent text-muted-foreground", className)}>Off</span>;
  return (
    <span
      className={cn("pill tint", className)}
      style={{ "--c": shift.color } as React.CSSProperties}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: shift.color }} />
      {shift.name}
      {!compact && <span className="font-normal tabular">{shift.startTime}–{shift.endTime}</span>}
      {shift.isExtreme && <Flame className="h-3 w-3" />}
    </span>
  );
}

export function RotaStatus({ rota }: { rota: Pick<RotaView, "status" | "startDate" | "endDate"> }) {
  const fmt = useRegion();
  const t = fmt.today();
  if (rota.status === "DRAFT") return <StatusPill status="DRAFT" label="Draft, not published" />;
  if (rota.endDate < t) return <StatusPill status="CLOSED" label="Finished" />;
  if (rota.startDate > t) return <StatusPill status="OPEN" label="Upcoming" />;
  return <StatusPill status="ACTIVE" label="Live now" />;
}

export function WarningList({ warnings, className }: { warnings: Warning[]; className?: string }) {
  const serious = warnings.filter(w => w.code !== "ON_LEAVE");
  const leave = warnings.filter(w => w.code === "ON_LEAVE");
  if (!warnings.length) return null;
  return (
    <div className={cn("space-y-2", className)}>
      {serious.length > 0 && (
        <Callout tone="warn" icon={AlertTriangle} title={`${serious.length} coverage ${serious.length === 1 ? "issue" : "issues"}`}>
          <ul className="list-disc space-y-0.5 pl-4">{serious.map((w, i) => <li key={i}>{describeWarning(w)}</li>)}</ul>
        </Callout>
      )}
      {leave.length > 0 && <p className="text-[12.5px] text-muted-foreground">Not assigned because of leave: {leave.map(w => (w as any).memberName).join(", ")}.</p>}
    </div>
  );
}

export function NoTeams({ canCreate }: { canCreate?: boolean }) {
  return (
    <div className="surface">
      <EmptyState
        icon={Users}
        title="You’re not on a rota yet"
        description={canCreate ? "Create a team, add people and define its shifts in Workforce setup, then generate the first rota." : "When a manager adds you to a team, its rota shows up here."}
        action={canCreate ? <a href="/admin" className="text-[13px] font-medium text-primary hover:underline">Open workforce setup</a> : undefined}
      />
    </div>
  );
}

/** Rest and hours problems, for whoever is building the rota. Teams can choose to refuse publishing while any remain. */
export function GuardList({ notes }: { notes: GuardNote[] }) {
  const hard = notes.filter(n => n.code !== "NIGHTS");
  if (!notes.length) return null;
  return (
    <Callout tone={hard.length ? "warn" : "info"} icon={HeartPulse} title={`Rest and hours: ${notes.length} to check`}>
      <ul className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">{notes.map(n => <li key={n.memberId + n.code}><span className="text-foreground">{n.memberName}</span> {n.text}</li>)}</ul>
    </Callout>
  );
}
