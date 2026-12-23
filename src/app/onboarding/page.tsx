"use client";

import * as React from "react";
import { ClipboardCheck, Loader2, Pencil, Plus, Trash2, UserRoundCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, PageHeader, PageSkeleton, PageTabs, Panel, PersonAvatar, Skeleton, StatusPill, Tag } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { ConfirmDialog, LoadError, Progress, messageOf, personName, useMe, usePeople, type PersonLite } from "@/components/work/shared";
import { ReassignDialog, StartDialog, TemplateDialog, ownerLabel, type Kind, type Template, type Templates } from "@/components/work/checklist-dialogs";
import { cn } from "@/lib/utils";

type ChecklistTask = { id: string; title: string; owner: string; assigneeId: string | null; assignee: { id: string; name: string | null } | null; dueDate: string | null; done: boolean };
type Checklist = { id: string; kind: Kind; status: "OPEN" | "DONE"; startDate: string; user: PersonLite; tasks: ChecklistTask[] };
type MyTask = ChecklistTask & { checklist: { id: string; kind: Kind; user: { id: string; name: string | null } } };
type Tab = "mine" | "open" | "done" | "templates";

const isOverdue = (t: ChecklistTask, today: string) => !t.done && !!t.dueDate && t.dueDate.slice(0, 10) < today;
/** Open tasks by due date, so overdue ones come first, then what is finished. */
const inOrder = (a: ChecklistTask, b: ChecklistTask) => Number(a.done) - Number(b.done) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");

function TaskRow({ task, about, canTick, onReassign, onTicked }: { task: ChecklistTask; about?: string; canTick: boolean; onReassign?: () => void; onTicked: () => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const late = isOverdue(task, fmt.today());
  const tick = async () => {
    setBusy(true);
    try { await api(`/api/onboarding/tasks/${task.id}`, { method: "PATCH", json: { done: !task.done } }); onTicked(); }
    catch (e) { toast({ variant: "destructive", title: "The task wasn’t updated", description: messageOf(e) }); }
    finally { setBusy(false); }
  };
  const id = `ck-${task.id}`;
  return (
    <li className="flex items-start gap-3 px-4 py-2.5 text-[13px]">
      <span className="flex h-5 w-4 shrink-0 items-center">{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" /> : <Checkbox id={id} checked={task.done} disabled={!canTick} onCheckedChange={tick} />}</span>
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className={cn("break-words", canTick && "cursor-pointer", task.done && "text-muted-foreground line-through")}>{task.title}</label>
        <p className="text-[12px] text-muted-foreground">{about ?? (task.assignee ? personName(task.assignee) : "Nobody assigned")}{!about && `, as ${ownerLabel(task.owner)}`}</p>
      </div>
      {task.dueDate && <span className={cn("shrink-0 text-[12px]", late ? "font-medium text-destructive" : "text-muted-foreground")}>{late ? "Overdue, " : task.done ? "" : "Due "}{fmt.day(task.dueDate, "short")}</span>}
      {onReassign && !task.done && <Button variant="ghost" size="icon" className="-my-1 h-7 w-7" aria-label={`Reassign “${task.title}”`} onClick={onReassign}><UserRoundCog className="h-3.5 w-3.5" /></Button>}
    </li>
  );
}

function ChecklistPanel({ c, onReassign, onChanged }: { c: Checklist; onReassign: (t: ChecklistTask) => void; onChanged: () => void }) {
  const me = useMe();
  const fmt = useRegion();
  const done = c.tasks.filter(t => t.done).length, late = c.tasks.filter(t => isOverdue(t, fmt.today())).length;
  return (
    <Panel
      title={<span className="flex items-center gap-2.5"><PersonAvatar name={personName(c.user)} image={c.user.image} size="sm" />{personName(c.user)}</span>}
      description={`${c.kind === "ONBOARDING" ? "First day" : "Last day"} ${fmt.day(c.startDate)}. ${done} of ${c.tasks.length} done.`}
      actions={<>{late > 0 && <StatusPill status="OVERDUE" label={`${late} overdue`} />}<Tag>{c.kind === "ONBOARDING" ? "Joining" : "Leaving"}</Tag></>}
    >
      <div className="px-4 pt-3"><Progress value={c.tasks.length ? (done / c.tasks.length) * 100 : 0} label={`${personName(c.user)}’s checklist`} done={c.status === "DONE"} /></div>
      <ul className="mt-2 divide-y">{[...c.tasks].sort(inOrder).map(t => <TaskRow key={t.id} task={t} canTick={me.isHr || t.assigneeId === me.id} onReassign={me.isHr ? () => onReassign(t) : undefined} onTicked={onChanged} />)}</ul>
    </Panel>
  );
}

function TemplatesTab({ data, onChanged }: { data: Templates; onChanged: () => void }) {
  const [editing, setEditing] = React.useState<Template | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Template | null>(null);
  return (
    <>
      <Panel title="Your templates" description="Start a checklist from one of these, or from the standard list." actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> New template</Button>}>
        {data.templates.length === 0 ? <EmptyState icon={ClipboardCheck} title="No templates yet" description="Until you add one, checklists use the standard list." /> : (
          <ul className="divide-y">
            {data.templates.map(t => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{t.name}</p><p className="text-[12px] text-muted-foreground">{t.kind === "ONBOARDING" ? "Joining" : "Leaving"}, {t.items.length} {t.items.length === 1 ? "task" : "tasks"}</p></div>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Delete ${t.name}`} onClick={() => setRemoving(t)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {editing && <TemplateDialog template={editing === "new" ? null : editing} defaults={data.defaults} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
      {removing && <ConfirmDialog title={`Delete ${removing.name}?`} description="The template is removed. Checklists already started from it keep their tasks." action="Delete template" onClose={() => setRemoving(null)} onConfirm={async () => { await api(`/api/onboarding/templates/${removing.id}`, { method: "DELETE" }); onChanged(); }} />}
    </>
  );
}

export default function OnboardingPage() {
  const me = useMe();
  const fmt = useRegion();
  const { toast } = useToast();
  const [tab, setTab] = React.useState<Tab>("mine");
  const [starting, setStarting] = React.useState(false);
  const [moving, setMoving] = React.useState<ChecklistTask | null>(null);
  const mine = useApi<MyTask[]>("/api/onboarding/tasks");
  const list = useApi<Checklist[]>("/api/onboarding/checklists");
  const templates = useApi<Templates>(me.isHr ? "/api/onboarding/templates" : null);
  const people = usePeople(me.isHr);
  const active = (people.data ?? []).filter(p => p.isActive !== false);
  const today = fmt.today();
  const error = mine.error ?? list.error;
  const refresh = () => { mine.reload(); list.reload(); };

  if (error) return <div className="space-y-5"><PageHeader title="Onboarding and offboarding" /><LoadError error={error} what="checklists" onRetry={refresh} /></div>;
  if (!mine.data || !list.data) return <PageSkeleton />;

  const myTasks = [...mine.data].sort(inOrder);
  const overdueIn = (c: Checklist) => c.tasks.filter(t => isOverdue(t, today)).length;
  const open = list.data.filter(c => c.status === "OPEN").sort((a, b) => overdueIn(b) - overdueIn(a) || a.startDate.localeCompare(b.startDate));
  const done = list.data.filter(c => c.status === "DONE");
  const shown = tab === "done" ? done : open;
  const start = me.isHr && <Button disabled={!templates.data || !people.data} onClick={() => setStarting(true)}><Plus /> Start checklist</Button>;

  return (
    <div className="space-y-5">
      <PageHeader title="Onboarding and offboarding" description="Who has to do what when someone starts or leaves, and by when." actions={start} />
      <PageTabs className="overflow-x-auto" value={tab} onChange={setTab} tabs={[{ value: "mine", label: "My tasks", count: myTasks.length }, { value: "open", label: "In progress", count: open.length }, { value: "done", label: "Finished", count: done.length }, ...(me.isHr ? [{ value: "templates" as Tab, label: "Templates" }] : [])]} />
      {tab === "mine" ? (
        <div className="surface">
          {myTasks.length === 0 ? <EmptyState icon={ClipboardCheck} title="Nothing for you to do" description="Tasks you are given when someone joins or leaves appear here." />
            : <ul className="divide-y">{myTasks.map(t => <TaskRow key={t.id} task={t} canTick about={t.checklist.user.id === me.id ? `Your ${t.checklist.kind === "ONBOARDING" ? "first days" : "last days"}` : `${personName(t.checklist.user)} is ${t.checklist.kind === "ONBOARDING" ? "joining" : "leaving"}`} onTicked={refresh} />)}</ul>}
        </div>
      ) : tab === "templates" ? (
        templates.error ? <LoadError error={templates.error} what="templates" onRetry={templates.reload} /> : templates.data ? <TemplatesTab data={templates.data} onChanged={templates.reload} /> : <Skeleton className="h-64" />
      ) : shown.length === 0 ? (
        <div className="surface"><EmptyState icon={ClipboardCheck} title={tab === "open" ? "No checklists in progress" : "No finished checklists"} description={me.isHr ? "Start one when someone accepts an offer or resigns." : "Checklists you take part in appear here."} action={tab === "open" ? start || undefined : undefined} /></div>
      ) : <div className="grid items-start gap-4 xl:grid-cols-2">{shown.map(c => <ChecklistPanel key={c.id} c={c} onReassign={setMoving} onChanged={refresh} />)}</div>}
      {starting && templates.data && <StartDialog people={people.data ?? []} templates={templates.data} onClose={() => setStarting(false)} onSaved={() => { setStarting(false); setTab("open"); toast({ title: "Checklist started" }); refresh(); }} />}
      {moving && <ReassignDialog task={moving} people={active} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); refresh(); }} />}
    </div>
  );
}
