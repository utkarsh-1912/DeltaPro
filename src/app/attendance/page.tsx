"use client";

import * as React from "react";
import { useSession } from "next-auth/react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, PageSkeleton, PageTabs, Skeleton } from "@/components/page";
import { usePaged } from "@/components/paged";
import { UpgradeNotice, useApi } from "@/components/use-api";
import { Clock } from "@/components/attendance/clock";
import { CorrectionDialog, CorrectionQueue, MyCorrections, type CorrectionDraft } from "@/components/attendance/corrections";
import { AttendanceSettingsForm } from "@/components/attendance/settings-form";
import { TeamSessions } from "@/components/attendance/team";
import { WeekPanel, WeekSkeleton } from "@/components/attendance/week";
import type { AttendanceSettings, Correction, Week } from "@/components/attendance/types";

type Tab = "hours" | "corrections" | "team" | "settings";

const LoadFailed = ({ title, message, retry }: { title: string; message?: string; retry: () => void }) => (
  <div className="surface"><EmptyState icon={CalendarClock} title={title} description={message} action={<Button variant="outline" onClick={retry}>Try again</Button>} /></div>
);

/** Someone else's week, opened from the team list. */
function PersonWeek({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [day, setDay] = React.useState<string | null>(null);
  const week = useApi<Week>(`/api/attendance/week?userId=${userId}${day ? `&day=${day}` : ""}`);
  if (week.error) return <LoadFailed title="Couldn’t load this week" message={week.error.message} retry={week.reload} />;
  if (!week.data || week.data.person.id !== userId) return <WeekSkeleton />;
  return <WeekPanel week={week.data} title={week.data.person.name} loading={week.loading} onDay={setDay} actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>} />;
}

export default function AttendancePage() {
  const { data: session } = useSession();
  const role = session?.user?.role ?? "";
  const manages = ["ADMIN", "HR", "PM"].includes(role);
  const configures = role === "ADMIN" || role === "HR";
  const [tab, setTab] = React.useState<Tab>("hours");
  const [day, setDay] = React.useState<string | null>(null);
  const [person, setPerson] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<CorrectionDraft | null>(null);
  const current = useApi<Week>("/api/attendance/week");
  const chosen = useApi<Week>(day ? `/api/attendance/week?day=${day}` : null);
  const settings = useApi<AttendanceSettings>("/api/attendance/settings");
  const me = session?.user?.id;
  const mine = usePaged<Correction>(me ? `/api/attendance/requests?userId=${me}` : null);
  const waiting = usePaged<Correction, { total: number }>(manages ? "/api/attendance/requests?waiting=1" : null);

  if ((current.loading && !current.data) || (settings.loading && !settings.data)) return <PageSkeleton />;
  const failed = current.error ?? settings.error;
  if (failed?.status === 402) return <UpgradeNotice error={failed} isAdmin={role === "ADMIN"} />;
  const header = <PageHeader title="Attendance" description="Clock in and out, and see your hours beside what was scheduled." />;
  if (!current.data || !settings.data) return <div className="space-y-6">{header}<LoadFailed title="Couldn’t load attendance" message={failed?.message} retry={() => { current.reload(); settings.reload(); }} /></div>;

  const week = day ? chosen.data : current.data;
  const refresh = () => { current.reload(); chosen.reload(); };
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "hours", label: "Your hours" },
    { value: "corrections", label: "Corrections" },
    ...(manages ? [{ value: "team" as const, label: "Team", count: waiting.page?.total || undefined }] : []),
    ...(configures ? [{ value: "settings" as const, label: "Settings" }] : []),
  ];
  const requestsView = (requests: typeof mine, view: React.ReactNode) =>
    requests.error ? <LoadFailed title="Couldn’t load corrections" message={requests.error.message} retry={requests.reload} /> : !requests.page ? <div className="surface p-4"><Skeleton className="h-32" /></div> : view;

  return (
    <div className="space-y-6">
      {header}
      <PageTabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === "hours" && (
        <>
          <Clock week={current.data} settings={settings.data} onChanged={refresh} />
          {day && chosen.error ? <LoadFailed title="Couldn’t load that week" message={chosen.error.message} retry={chosen.reload} />
            : !week ? <WeekSkeleton />
              : <WeekPanel week={week} title={week.days.some(d => d.day === week.today) ? "This week" : "Earlier week"} loading={chosen.loading || current.loading} onDay={setDay} onFix={(d, type) => setDraft({ day: d, type })} />}
        </>
      )}
      {tab === "corrections" && requestsView(mine, <MyCorrections list={mine} onNew={() => setDraft({})} />)}
      {tab === "team" && manages && (
        <>
          {requestsView(waiting, <CorrectionQueue list={waiting} onDecided={waiting.reload} />)}
          {person && <PersonWeek key={person} userId={person} onClose={() => setPerson(null)} />}
          <TeamSessions onOpen={setPerson} />
        </>
      )}
      {tab === "settings" && configures && <AttendanceSettingsForm settings={settings.data} onSaved={settings.reload} />}
      {draft && <CorrectionDialog week={current.data} draft={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); mine.reload(); refresh(); }} />}
    </div>
  );
}
