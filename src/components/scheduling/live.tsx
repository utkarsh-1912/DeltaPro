"use client";

import * as React from "react";
import { useApi } from "@/components/use-api";
import { cn } from "@/lib/utils";

export type LiveState = "ON" | "LATE" | "DUE" | "DONE" | "AWAY" | "OFF";
export type LivePerson = { memberId: string; name: string; state: LiveState; remote: boolean; linked: boolean; shift: { id: string; name: string; color: string; startTime: string; endTime: string } | null };
export type LiveTeam = { id: string; name: string; manage: boolean; day: string; minute: number; timezone: string; people: LivePerson[]; shifts: { id: string; name: string; color: string; startTime: string; endTime: string; start: number; /** Where it falls on the organization's clock. */ dialStart: number; length: number; minTeam: number }[] };
type Floor = { day: string; minute: number; timezone: string; teams: LiveTeam[] };

export const LIVE_LABEL: Record<LiveState, string> = { ON: "On", LATE: "Late", DUE: "Due", DONE: "Finished", AWAY: "Away", OFF: "Off" };
const TONE: Record<LiveState, string> = { ON: "bg-success beacon", LATE: "bg-warning", DUE: "bg-info", DONE: "bg-subtle", AWAY: "border-2 border-destructive", OFF: "border border-subtle" };
export const LiveDot = ({ state }: { state: LiveState }) => <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", TONE[state])} />;

/** The floor, refreshed every 30 seconds while the tab is visible. The clock ticks between refreshes. */
export function useLiveFloor() {
  const api = useApi<Floor>("/api/scheduling/live");
  // Keep the last good picture through a failed refresh.
  const [last, setLast] = React.useState<{ floor: Floor; at: number } | null>(null);
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  const { reload, data } = api;
  React.useEffect(() => { if (data) setLast({ floor: data, at: Date.now() }); }, [data]);
  React.useEffect(() => {
    const refresh = () => { if (!document.hidden) reload(); };
    const a = setInterval(refresh, 30_000), b = setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(a); clearInterval(b); document.removeEventListener("visibilitychange", refresh); };
  }, [reload]);
  const elapsed = last ? Math.floor((Date.now() - last.at) / 60000) : 0;
  return { data: data ?? last?.floor ?? null, /** Minute of the day now, from one the server sent. */ now: (minute: number) => (minute + elapsed) % 1440, error: api.error, loading: api.loading };
}
