"use client";

import * as React from "react";
import { Building2, Home, Loader2, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/page";
import { useRegion } from "@/components/region";
import { api } from "@/components/use-api";
import { useNow } from "@/components/people/local-time";
import { useToast } from "@/hooks/use-toast";
import { currentPosition, hoursText, minutesSince, type AttendanceSettings, type Week } from "./types";

const RANGE_CHECK_MS = 5 * 60_000;

/** Clock in or out. Location is asked for only when the office check is on and the person is at the office. */
export function Clock({ week, settings, onChanged }: { week: Week; settings: AttendanceSettings; onChanged: () => void }) {
  const { toast } = useToast();
  const { moment } = useRegion();
  const now = useNow();
  const [mode, setMode] = React.useState<"office" | "remote">("office");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const open = week.open;
  const today = week.days.find(d => d.day === week.today);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const remote = open ? open.isWfh : mode === "remote";
      // Clocking out never waits on a location.
      const at = settings.geofencingEnabled && !remote ? await currentPosition().catch(e => { if (open) return null; throw e; }) : null;
      if (open) await api(`/api/attendance/${open.id}`, { method: "PATCH", json: at ?? {} });
      else await api("/api/attendance", { method: "POST", json: { isWfh: remote, ...at } });
      toast({ title: open ? "Clocked out" : "Clocked in" });
      onChanged();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  // Office sessions end when the person has left. The server compares the distance and answers 409 while they are still inside.
  const watched = open && !open.isWfh && settings.geofencingEnabled && settings.autoLogoutOutOfRange ? open.id : null;
  const changed = React.useRef(onChanged);
  React.useEffect(() => { changed.current = onChanged; }, [onChanged]);
  React.useEffect(() => {
    if (!watched) return;
    const t = setInterval(async () => {
      try {
        await api(`/api/attendance/${watched}`, { method: "PATCH", json: { ...(await currentPosition()), reason: "OUT_OF_RANGE" } });
      } catch { return; }
      toast({ title: "Clocked out automatically", description: "You left the office. If that’s wrong, ask for a correction." });
      changed.current();
    }, RANGE_CHECK_MS);
    return () => clearInterval(t);
  }, [watched, toast]);

  return (
    <section className="surface flex flex-wrap items-center gap-x-6 gap-y-4 p-4" aria-label="Clock in or out">
      <div className="min-w-0 flex-1 basis-56">
        <p className="kpi" aria-live="off">{open ? hoursText(minutesSince(open.loginTime, now)) : moment(now, "time", week.timezone)}</p>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {open
            ? `Clocked in at ${moment(open.loginTime, "time", week.timezone)}, ${open.isWfh ? "remote" : "office"}`
            : today?.shift ? `${today.shift.name} today, ${moment(today.shift.start, "time", week.timezone)} to ${moment(today.shift.end, "time", week.timezone)}`
              : today?.scheduledMinutes ? `${hoursText(today.scheduledMinutes)} scheduled today` : "Nothing scheduled today"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {!open && settings.wfhAllowed && <Segmented value={mode} onChange={setMode} disabled={busy} options={[{ value: "office", label: "Office", icon: Building2 }, { value: "remote", label: "Remote", icon: Home }]} />}
        <Button onClick={toggle} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : open ? <LogOut /> : <LogIn />} {open ? "Clock out" : "Clock in"}</Button>
      </div>
      {!open && settings.geofencingEnabled && (mode === "office" || !settings.wfhAllowed) && <p className="basis-full text-[12.5px] text-muted-foreground">Your location is checked against the office and saved with this clock-in.</p>}
      {error && <p role="alert" className="basis-full text-[13px] text-destructive">{error}</p>}
    </section>
  );
}
