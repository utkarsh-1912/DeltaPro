"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CalendarOff, Check, FileText, Loader2, Repeat, Timer, X } from "lucide-react";
import { AskIcon } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { SUGGESTIONS, useAssistant } from "@/components/assistant";
import { ModuleIcon } from "@/components/module-icons";
import { EmptyState, PageSkeleton, Panel, StatusPill } from "@/components/page";
import { useRegion } from "@/components/region";
import { useLiveFloor } from "@/components/scheduling/live";
import { ShiftChip } from "@/components/scheduling/shared";
import { ShiftDial } from "@/components/shift-dial";
import { api, useApi } from "@/components/use-api";
import { cn } from "@/lib/utils";

type Item = { id: string; module: string; title: string; detail: string; reason: string; due: string | null; href: string; urgency: "now" | "week" | "later"; decide?: { url: string; approve: object; reject: object } };
type Shift = { name: string; startTime: string; endTime: string; color: string; isExtreme: boolean } | null;
type Home = {
  today: string; timezone: string; contractor: boolean; total: number; items: Item[]; incomplete: boolean;
  week: { workedMinutes: number; scheduledMinutes: number; open: { loginTime: string; isWfh: boolean } | null; days: { day: string; workedMinutes: number; scheduledMinutes: number; off: string | null }[] };
  balances: { name: string; available: number; total: number }[];
  schedule: { shifts: { rotaId: string; team: string; startDate: string; endDate: string; shift: Shift }[]; weekends: { team: string; date: string }[] };
  leave: { id: string; name: string; startDate: string; endDate: string; duration: number; status: string }[];
};

const GROUPS: { key: Item["urgency"]; label: string }[] = [
  { key: "now", label: "Today and tomorrow" },
  { key: "week", label: "This week" },
  { key: "later", label: "When you can" },
];
const hours = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${Math.round(m % 60)}m` : ""}`;

function WorkRow({ item, onDone }: { item: Item; onDone: (id: string) => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<"approve" | "reject" | null>(null);
  const decide = async (choice: "approve" | "reject") => {
    setBusy(choice);
    try {
      await api(item.decide!.url, { method: "PATCH", json: item.decide![choice] });
      toast({ title: choice === "approve" ? "Approved" : "Declined", description: item.title });
      onDone(item.id);
    } catch (e) {
      toast({ variant: "destructive", title: "Not changed", description: e instanceof Error ? e.message : "Try again." });
      setBusy(null);
    }
  };
  return (
    <motion.li layout exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.2 }} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3 sm:flex-nowrap">
      <ModuleIcon name={item.module} className="h-6 w-6" />
      <Link href={item.href} className="group min-w-0 flex-1 basis-[70%] sm:basis-auto">
        <p className="truncate text-[14px] font-medium group-hover:underline">{item.title}</p>
        <p className="truncate text-[12.5px] text-muted-foreground">{item.detail}</p>
        <p className={cn("mt-0.5 truncate text-[12.5px]", item.urgency === "now" ? "text-warning" : "text-muted-foreground")}>{item.reason}</p>
      </Link>
      {item.decide ? (
        <div className="ml-auto flex shrink-0 gap-1.5">
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decide("reject")}>{busy === "reject" ? <Loader2 className="animate-spin" /> : <X />} Decline</Button>
          <Button size="sm" disabled={!!busy} onClick={() => decide("approve")}>{busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button>
        </div>
      ) : (
        <Button asChild size="sm" variant="ghost" className="ml-auto shrink-0"><Link href={item.href} aria-label={`Open: ${item.title}`}>Open <ArrowRight /></Link></Button>
      )}
    </motion.li>
  );
}

function WeekBars({ week, today }: { week: Home["week"]; today: string }) {
  const fmt = useRegion();
  const top = Math.max(60, ...week.days.map(d => Math.max(d.workedMinutes, d.scheduledMinutes)));
  return (
    <div className="grid grid-cols-7 gap-1.5 px-4 pb-4 pt-3" role="img" aria-label={`${hours(week.workedMinutes)} worked of ${hours(week.scheduledMinutes)} planned`}>
      {week.days.map(d => (
        <div key={d.day} title={`${fmt.day(d.day, "weekday")}: ${hours(d.workedMinutes)} of ${hours(d.scheduledMinutes)}`} className="text-center">
          <div className="relative h-20 overflow-hidden rounded-md bg-muted/40">
            <span className="absolute inset-x-0 bottom-0 rounded-md bg-muted-foreground/20" style={{ height: `${(d.scheduledMinutes / top) * 100}%` }} />
            <span className="absolute inset-x-0 bottom-0 rounded-md bg-[linear-gradient(hsl(var(--beam)),hsl(var(--primary)))]" style={{ height: `${(d.workedMinutes / top) * 100}%` }} />
          </div>
          <p className={cn("mt-1.5 text-[11.5px]", d.day === today ? "font-semibold text-foreground" : "text-muted-foreground")}>{fmt.day(d.day, "weekday").slice(0, 2)}</p>
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const fmt = useRegion();
  const { data: session } = useSession();
  const home = useApi<Home>("/api/home");
  const floor = useLiveFloor();
  const assistant = useAssistant();
  const [question, setQuestion] = React.useState("");
  const [done, setDone] = React.useState<string[]>([]);
  const [hour, setHour] = React.useState<number | null>(null);
  React.useEffect(() => setHour(new Date().getHours()), []);

  if (home.loading && !home.data) return <PageSkeleton />;
  if (!home.data) return <div className="surface"><EmptyState icon={Timer} title="Home didn’t load" description={home.error?.message ?? "Check your connection and try again."} action={<Button onClick={home.reload}>Try again</Button>} /></div>;
  const { week, items, schedule, balances, leave, contractor, today, total, incomplete } = home.data;
  const waiting = items.filter(i => !done.includes(i.id));
  const urgent = waiting.filter(i => i.urgency === "now").length;
  const everyone = floor.data?.teams.flatMap(t => t.people) ?? [];
  const firstName = (session?.user?.name || "").split(" ")[0];
  const greeting = hour === null ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-5">
      <section className="surface grid items-center gap-8 overflow-hidden p-6 sm:p-8 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">{fmt.day(today, "weekday")}</p>
          <h1 className="mt-1.5 text-[30px] font-semibold leading-[1.08] tracking-[-0.045em] sm:text-[40px]">{greeting}{firstName && <>, <span className="glow-text">{firstName}</span></>}</h1>
          <p className="mt-2.5 text-[14px] text-muted-foreground">
            {urgent ? `${urgent} ${urgent === 1 ? "thing needs" : "things need"} you by tomorrow.` : waiting.length ? "Nothing is due by tomorrow." : "Nothing is waiting for you."}
            {week.open && ` Clocked in since ${fmt.moment(week.open.loginTime, "time")}${week.open.isWfh ? ", working from home" : ""}.`}
          </p>
          <form onSubmit={e => { e.preventDefault(); assistant.open(question); setQuestion(""); }} className="mt-6 flex max-w-xl items-center gap-2 rounded-xl border bg-background/70 pl-4 pr-1.5 focus-within:border-ring">
            <AskIcon className="h-4 w-4 shrink-0" />
            <input value={question} onChange={e => setQuestion(e.target.value)} maxLength={300} aria-label="Ask Delta" placeholder="Ask, or say what you need: “take Friday off”" className="h-12 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            <Button type="submit" disabled={!question.trim()}>Ask</Button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            {SUGGESTIONS.slice(0, 3).map(q => <button key={q} type="button" onClick={() => assistant.open(q)} className="rounded-lg border px-2.5 py-1 text-[12.5px] text-muted-foreground transition-colors hover:border-ring/50 hover:text-foreground">{q}</button>)}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button asChild size="lg"><Link href="/attendance"><Timer /> {week.open ? "Clock out" : "Clock in"}</Link></Button>
            {contractor
              ? <Button asChild size="lg" variant="outline"><Link href="/invoices?new=1"><FileText /> New invoice</Link></Button>
              : <Button asChild size="lg" variant="outline"><Link href="/leave?new=1"><CalendarOff /> Request time off</Link></Button>}
          </div>
        </div>
        {floor.data && floor.data.teams.length > 0 && (
          <Link href="/live" className="block rounded-2xl p-1" aria-label="Open the live floor">
            <ShiftDial minute={floor.now(floor.data.minute)} label="clocked in" value={everyone.filter(p => p.state === "ON").length} shifts={floor.data.teams.flatMap(t => t.shifts.map(s => ({ ...s, start: s.dialStart, on: t.people.filter(p => p.state === "ON" && p.shift?.id === s.id).length })))} />
          </Link>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr] lg:items-start">
        <div className="space-y-5">
          {incomplete && <p role="status" className="rounded-lg border border-warning/40 px-4 py-2.5 text-[13px]">Part of this list didn’t load, so something may be missing. <button type="button" className="font-medium underline underline-offset-4" onClick={home.reload}>Try again</button></p>}
          {waiting.length === 0 ? (
            <div className="surface"><EmptyState icon={Check} title="You’re clear" description="Requests, shifts to cover, reviews and tasks show up here in the order they need you." /></div>
          ) : GROUPS.map(g => {
            const list = waiting.filter(i => i.urgency === g.key);
            return list.length > 0 && (
              <Panel key={g.key} title={g.label} actions={<span className="font-mono text-[12.5px] text-muted-foreground">{list.length}</span>}>
                <ul className="divide-y"><AnimatePresence initial={false}>{list.map(i => <WorkRow key={i.id} item={i} onDone={id => setDone(d => [...d, id])} />)}</AnimatePresence></ul>
              </Panel>
            );
          })}
          {total > items.length && <p className="text-[12.5px] text-muted-foreground">Showing the first {items.length} of {total}. The rest are in their own pages.</p>}
        </div>

        <div className="space-y-5">
          <Panel title="Your week" actions={<Button asChild variant="ghost" size="sm"><Link href="/attendance">Details</Link></Button>}>
            <p className="px-4 pt-3 text-[13px] text-muted-foreground"><span className="font-mono text-[22px] tracking-[-0.05em] text-foreground">{hours(week.workedMinutes)}</span> of {hours(week.scheduledMinutes)} planned</p>
            <WeekBars week={week} today={today} />
          </Panel>

          {(schedule.shifts.length > 0 || schedule.weekends.length > 0) && (
            <Panel title="Your shifts" actions={<Button asChild variant="ghost" size="sm"><Link href="/swaps?new=1"><Repeat /> Swap</Link></Button>}>
              <ul className="divide-y">
                {schedule.shifts.slice(0, 3).map(s => (
                  <li key={s.rotaId + s.team} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0"><p className="truncate text-[13px] font-medium">{fmt.range(s.startDate, s.endDate)}</p><p className="text-[12px] text-muted-foreground">{s.team}</p></div>
                    <ShiftChip shift={s.shift} compact />
                  </li>
                ))}
                {schedule.weekends.length > 0 && <li className="px-4 py-2.5 text-[12.5px] text-muted-foreground">Covering days off: {schedule.weekends.slice(0, 3).map(w => fmt.day(w.date, "weekday")).join(", ")}</li>}
              </ul>
            </Panel>
          )}

          <Panel title="Time off" actions={<Button asChild variant="ghost" size="sm"><Link href="/leave">Open</Link></Button>}>
            {balances.length === 0 && leave.length === 0 ? <p className="px-4 py-5 text-[13px] text-muted-foreground">No paid leave applies to you.</p> : (
              <ul className="divide-y">
                {balances.map(b => (
                  <li key={b.name} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-[13px]"><span className="truncate">{b.name}</span><span className="shrink-0 text-muted-foreground"><span className="font-mono text-foreground">{fmt.number(b.available)}</span> of {fmt.number(b.total)} days</span></li>
                ))}
                {leave.map(r => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5"><div className="min-w-0"><p className="truncate text-[13px] font-medium">{fmt.range(r.startDate, r.endDate)}</p><p className="text-[12px] text-muted-foreground">{r.name}</p></div><StatusPill status={r.status} /></li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
