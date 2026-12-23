"use client";

import * as React from "react";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, PersonAvatar, Skeleton, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { DownloadCsv, ShowMore, usePaged } from "@/components/paged";
import { useNow } from "@/components/people/local-time";
import { localNow } from "@/lib/region";
import { clockAt, hoursText, minutesSince } from "./types";

const SESSIONS = "/api/attendance?team=true";
type TeamLog = { id: string; userId: string; loginTime: string; logoutTime: string | null; isWfh: boolean; status: string; timezone: string; user: { name: string | null; image: string | null; role: string } };

/** Sessions from the last seven days, each on the person's own clock. */
export function TeamSessions({ onOpen }: { onOpen: (userId: string) => void }) {
  const { moment, today } = useRegion();
  const now = useNow();
  const team = usePaged<TeamLog>(SESSIONS, { field: "logs" });
  const logs = team.items;
  const stamp = (v: string, tz: string) => `${localNow(tz, new Date(v)).day} ${clockAt(v, tz)}`;
  const row = (l: TeamLog) => ({
    name: l.user.name, place: l.isWfh ? "Remote" : "Office", clockedIn: stamp(l.loginTime, l.timezone), clockedOut: l.logoutTime ? stamp(l.logoutTime, l.timezone) : "", timezone: l.timezone, minutes: minutesSince(l.loginTime, l.logoutTime ?? now),
  });
  return (
    <Panel title="Last 7 days" description="Times are on each person’s own clock. Choose a name to see their week." actions={<DownloadCsv size="sm" url={SESSIONS} field="logs" filename={`attendance-${today()}.csv`} row={row} disabled={!logs.length} />}>
      {team.loading && !logs.length ? <div className="p-4"><Skeleton className="h-40" /></div> : logs.length === 0 ? (
        <EmptyState icon={Users} title={team.error ? "Couldn’t load your team" : "No clock-ins this week"} description={team.error?.message ?? "Sessions from people you manage show up here."} action={team.error ? <Button variant="outline" onClick={team.reload}>Try again</Button> : undefined} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b bg-muted/40"><tr><th className="table-head">Person</th><th className="table-head">Clocked in</th><th className="table-head">Clocked out</th><th className="table-head">Hours</th><th className="table-head">Where</th></tr></thead>
            <tbody>
              {logs.map(l => (
                <tr key={l.id} className="table-row">
                  <td className="table-cell"><button type="button" onClick={() => onOpen(l.userId)} className="flex items-center gap-2.5 rounded-md text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><PersonAvatar name={l.user.name} image={l.user.image} size="sm" />{l.user.name}</button></td>
                  <td className="table-cell whitespace-nowrap tabular-nums">{moment(l.loginTime, "dateTime", l.timezone)}</td>
                  <td className="table-cell whitespace-nowrap tabular-nums">{l.logoutTime ? <>{moment(l.logoutTime, "time", l.timezone)}{l.status === "AUTO_LOGOUT" && <span className="block text-[12px] text-warning">Automatic</span>}</> : <StatusPill status="ACTIVE" label="Working now" />}</td>
                  <td className="table-cell tabular-nums">{hoursText(minutesSince(l.loginTime, l.logoutTime ?? now))}</td>
                  <td className="table-cell">{l.isWfh ? "Remote" : "Office"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ShowMore list={team} label="Show earlier sessions" />
    </Panel>
  );
}
