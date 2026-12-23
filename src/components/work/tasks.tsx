"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronsUp, ChevronUp, Circle, Clock, Equal, Loader2, MessageSquare, Plus, UserRound, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel, PersonAvatar } from "@/components/page";
import { api } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { FormError, PersonSelect, messageOf, personName, type Employee, type PersonLite } from "@/components/work/shared";
import { cn } from "@/lib/utils";

export type Status = "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE";
export type Priority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";
export type TaskKind = "TASK" | "BUG" | "STORY" | "EPIC";
export type Task = {
  id: string; key: string; title: string; description: string | null; status: Status; priority: Priority; type: TaskKind;
  projectId: string; project: { id: string; key: string; name: string }; assigneeId: string | null; assignee: PersonLite | null; dueDate: string | null; reporter: PersonLite;
  updatedAt: string; createdAt: string; _count?: { taskComments: number };
};
export type TaskFields = Partial<Pick<Task, "title" | "description" | "status" | "priority" | "type" | "assigneeId" | "dueDate">>;
/** How many tasks match the filters, loaded or not. */
export type TaskCount = { status: Status; priority: Priority; count: number };
export const countOf = (counts: TaskCount[], status?: Status, priority?: Priority) => counts.reduce((n, c) => ((!status || c.status === status) && (!priority || c.priority === priority) ? n + c.count : n), 0);
export type ProjectLite = { id: string; key: string; name: string };

export const STATUSES: { value: Status; label: string; icon: LucideIcon; tone: string }[] = [
  { value: "TODO", label: "To do", icon: Circle, tone: "text-muted-foreground" },
  { value: "IN_PROGRESS", label: "In progress", icon: Clock, tone: "text-primary" },
  { value: "REVIEW", label: "In review", icon: AlertCircle, tone: "text-warning" },
  { value: "DONE", label: "Done", icon: CheckCircle2, tone: "text-success" },
];
export const PRIORITIES: { value: Priority; label: string; icon: LucideIcon; tone: string }[] = [
  { value: "URGENT", label: "Urgent", icon: ChevronsUp, tone: "text-destructive" },
  { value: "HIGH", label: "High", icon: ChevronUp, tone: "text-warning" },
  { value: "MEDIUM", label: "Medium", icon: Equal, tone: "text-muted-foreground" },
  { value: "LOW", label: "Low", icon: ChevronDown, tone: "text-subtle" },
];
export const KINDS: { value: TaskKind; label: string }[] = [{ value: "TASK", label: "Task" }, { value: "BUG", label: "Bug" }, { value: "STORY", label: "Story" }, { value: "EPIC", label: "Epic" }];
const statusOf = (s: Status) => STATUSES.find(x => x.value === s)!;
const priorityOf = (p: Priority) => PRIORITIES.find(x => x.value === p)!;

function PriorityMark({ value, text }: { value: Priority; text?: boolean }) {
  const p = priorityOf(value);
  return <span className="inline-flex items-center gap-1.5" title={`${p.label} priority`}><p.icon className={cn("h-3.5 w-3.5", p.tone)} aria-hidden />{text ? p.label : <span className="sr-only">{p.label} priority</span>}</span>;
}

/** The day a task is due, marked in words when it is late. Nothing once the task is done. */
export function DueDate({ task }: { task: Pick<Task, "dueDate" | "status"> }) {
  const fmt = useRegion();
  if (!task.dueDate || task.status === "DONE") return null;
  const due = task.dueDate.slice(0, 10), late = due < fmt.today();
  return <span className={cn("whitespace-nowrap", late && "text-destructive")}>{late ? "Late, " : ""}{fmt.day(due, "short")}</span>;
}

/** The way to move a task without dragging: works by keyboard and touch. */
export function StatusMenu({ task, onChange, compact }: { task: Pick<Task, "key" | "status">; onChange: (s: Status) => void; compact?: boolean }) {
  const s = statusOf(task.status);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={compact ? "ghost" : "outline"} size="sm" aria-label={`${task.key} is ${s.label.toLowerCase()}. Change status`} className={cn(compact && "h-6 px-1.5")}>
          <s.icon className={cn("h-3.5 w-3.5", s.tone)} />{!compact && s.label}<ChevronDown className="h-3 w-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={task.status} onValueChange={v => v !== task.status && onChange(v as Status)}>
          {STATUSES.map(o => <DropdownMenuRadioItem key={o.value} value={o.value}>{o.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AssigneeMenu({ task, people, onChange }: { task: Task; people: Employee[]; onChange: (id: string | null) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={task.assignee ? `${task.key} is assigned to ${personName(task.assignee)}. Change` : `Assign ${task.key}`}>
          {task.assignee ? <PersonAvatar name={personName(task.assignee)} image={task.assignee.image} size="xs" className="h-6 w-6" /> : <span className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed text-muted-foreground"><UserRound className="h-3 w-3" /></span>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
        <DropdownMenuLabel>Assign to</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={task.assigneeId ?? ""} onValueChange={v => v !== (task.assigneeId ?? "") && onChange(v || null)}>
          <DropdownMenuRadioItem value="">Nobody</DropdownMenuRadioItem>
          {people.map(p => <DropdownMenuRadioItem key={p.id} value={p.id}><span className="truncate">{personName(p)}</span></DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ViewProps = { tasks: Task[]; people: Employee[]; onOpen: (id: string) => void; onPatch: (task: Task, fields: TaskFields) => void };

function TaskCard({ task, people, onOpen, onPatch, dragging, onDrag }: Omit<ViewProps, "tasks"> & { task: Task; dragging: boolean; onDrag: (id: string | null) => void }) {
  const comments = task._count?.taskComments ?? 0;
  return (
    <li
      draggable
      onDragStart={e => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; onDrag(task.id); }}
      onDragEnd={() => onDrag(null)}
      className={cn("cursor-grab rounded-lg border bg-card p-3 hover:border-ring/50 active:cursor-grabbing", dragging && "opacity-40")}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-muted-foreground">{task.key}</span>
        <StatusMenu task={task} compact onChange={status => onPatch(task, { status })} />
      </div>
      <button type="button" onClick={() => onOpen(task.id)} className="mt-1 line-clamp-3 w-full rounded text-left text-[13.5px] font-medium leading-snug outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{task.title}</button>
      <div className="mt-2.5 flex items-center justify-between text-[12px] text-muted-foreground">
        <span className="flex items-center gap-2.5">
          <PriorityMark value={task.priority} />
          <span>{KINDS.find(k => k.value === task.type)?.label}</span>
          <DueDate task={task} />
          {comments > 0 && <span className="flex items-center gap-1"><MessageSquare className="h-3 w-3" aria-hidden />{comments}<span className="sr-only"> comments</span></span>}
        </span>
        <AssigneeMenu task={task} people={people} onChange={assigneeId => onPatch(task, { assigneeId })} />
      </div>
    </li>
  );
}

function QuickAdd({ status, priority, projects, projectId: suggested, onAdded }: { status: Status; priority?: Priority; projects: ProjectLite[]; projectId: string; onAdded: (t: Task) => void }) {
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState("");
  const projectId = picked || suggested;
  const input = React.useRef<HTMLInputElement>(null);
  const close = () => { setOpen(false); setPicked(""); setError(null); };
  if (!open) return <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => setOpen(true)}><Plus /> Add task</Button>;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !projectId || saving) return;
    setSaving(true);
    setError(null);
    try {
      onAdded(await api<Task>("/api/tasks", { method: "POST", json: { title: title.trim(), projectId, status, priority } }));
      setTitle("");
      input.current?.focus();
    } catch (err) { setError(messageOf(err)); }
    finally { setSaving(false); }
  };
  return (
    <form onSubmit={add} onKeyDown={e => { if (e.key === "Escape") close(); }} className="space-y-2 rounded-lg border bg-card p-2">
      <Input ref={input} autoFocus aria-label="Task title" placeholder="What needs doing?" maxLength={300} value={title} onChange={e => setTitle(e.target.value)} />
      <Select value={projectId} onValueChange={setPicked}>
        <SelectTrigger aria-label="Project"><SelectValue placeholder="Choose a project" /></SelectTrigger>
        <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.key} · {p.name}</SelectItem>)}</SelectContent>
      </Select>
      <FormError message={error} />
      <div className="flex justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={close}>Close</Button>
        <Button type="submit" size="sm" disabled={!title.trim() || !projectId || saving}>{saving && <Loader2 className="animate-spin" />} Add task</Button>
      </div>
    </form>
  );
}

/** Columns by status. With `lanes`, also rows by priority, and dropping a card sets both. `moreDone` loads older finished tasks. */
export function TaskBoard({ tasks, people, projects, projectId, onOpen, onPatch, onAdded, lanes, counts, moreDone }: ViewProps & {
  projects: ProjectLite[]; projectId: string; onAdded: (t: Task) => void; lanes?: boolean; counts: TaskCount[]; moreDone: React.ReactNode;
}) {
  const [dragged, setDragged] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const rows: { value?: Priority; label?: string }[] = lanes ? PRIORITIES : [{}];
  const drop = (status: Status, priority?: Priority) => {
    const task = tasks.find(t => t.id === dragged);
    setDragged(null);
    setOver(null);
    if (!task) return;
    const fields: TaskFields = { ...(task.status !== status ? { status } : {}), ...(priority && task.priority !== priority ? { priority } : {}) };
    if (Object.keys(fields).length) onPatch(task, fields);
  };
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-3">
      <div className="min-w-[1040px] space-y-5">
        {rows.map(lane => (
          <section key={lane.value ?? "all"} aria-label={lane.label ? `${lane.label} priority` : "Board"}>
            {lane.value && <h2 className="mb-2 text-[13px] font-medium"><PriorityMark value={lane.value} text /></h2>}
            <div className="grid grid-cols-4 gap-3">
              {STATUSES.map(col => {
                const cards = tasks.filter(t => t.status === col.value && (!lane.value || t.priority === lane.value));
                const key = `${lane.value}-${col.value}`;
                const total = countOf(counts, col.value, lane.value);
                return (
                  <section
                    key={col.value}
                    aria-label={`${col.label}, ${total} tasks`}
                    onDragOver={e => { if (!dragged) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== key) setOver(key); }}
                    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
                    onDrop={e => { e.preventDefault(); drop(col.value, lane.value); }}
                    className={cn("flex min-w-0 flex-col rounded-xl border bg-muted/40 p-2", over === key && "border-primary bg-accent")}
                  >
                    <h3 className="flex items-center gap-2 px-1 pb-2 pt-1 text-[13px] font-medium"><col.icon className={cn("h-3.5 w-3.5", col.tone)} aria-hidden />{col.label}<span className="font-normal tabular text-muted-foreground">{total}</span></h3>
                    <ul className="space-y-2">{cards.map(t => <TaskCard key={t.id} task={t} people={people} onOpen={onOpen} onPatch={onPatch} dragging={dragged === t.id} onDrag={setDragged} />)}</ul>
                    {!lanes && col.value === "DONE" && moreDone}
                    <div className="mt-2"><QuickAdd status={col.value} priority={lane.value} projects={projects} projectId={projectId} onAdded={onAdded} /></div>
                  </section>
                );
              })}
            </div>
          </section>
        ))}
        {lanes && moreDone}
      </div>
    </div>
  );
}

export function TaskList({ tasks, people, onOpen, onPatch }: ViewProps) {
  const fmt = useRegion();
  return (
    <div className="surface overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="border-b bg-muted/40"><tr><th className="table-head">Task</th><th className="table-head">Status</th><th className="table-head hidden md:table-cell">Priority</th><th className="table-head hidden lg:table-cell">Project</th><th className="table-head">Due</th><th className="table-head">Assignee</th><th className="table-head hidden sm:table-cell">Updated</th></tr></thead>
        <tbody>
          {tasks.map(t => (
            <tr key={t.id} className="table-row">
              <td className="table-cell"><button type="button" onClick={() => onOpen(t.id)} className="rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t.title}</button><p className="font-mono text-[11.5px] text-muted-foreground">{t.key}</p></td>
              <td className="table-cell"><StatusMenu task={t} onChange={status => onPatch(t, { status })} /></td>
              <td className="table-cell hidden md:table-cell"><PriorityMark value={t.priority} text /></td>
              <td className="table-cell hidden text-muted-foreground lg:table-cell">{t.project.name}</td>
              <td className="table-cell"><DueDate task={t} /></td>
              <td className="table-cell"><AssigneeMenu task={t} people={people} onChange={assigneeId => onPatch(t, { assigneeId })} /></td>
              <td className="table-cell hidden whitespace-nowrap text-muted-foreground sm:table-cell" title={fmt.moment(t.updatedAt)}>{fmt.ago(t.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NewTaskDialog({ projects, people, projectId, onClose, onAdded }: { projects: ProjectLite[]; people: Employee[]; projectId: string; onClose: () => void; onAdded: (t: Task) => void }) {
  const [f, setF] = React.useState({ title: "", description: "", projectId, status: "TODO" as Status, priority: "MEDIUM" as Priority, type: "TASK" as TaskKind, assigneeId: null as string | null, dueDate: "" });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { onAdded(await api<Task>("/api/tasks", { method: "POST", json: { ...f, title: f.title.trim(), description: f.description.trim() || null, dueDate: f.dueDate || null } })); onClose(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>New task</DialogTitle><DialogDescription>The person you assign is told about it.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="nt-title">Title</FieldLabel><Input id="nt-title" required maxLength={300} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Order badges for the Nairobi office" /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="nt-desc">Description (optional)</FieldLabel><Textarea id="nt-desc" rows={4} maxLength={20000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-project">Project</FieldLabel><Choice id="nt-project" value={f.projectId} options={projects.map(p => ({ value: p.id, label: `${p.key} · ${p.name}` }))} onChange={v => setF({ ...f, projectId: v })} placeholder="Choose a project" /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-who">Assignee</FieldLabel><PersonSelect id="nt-who" value={f.assigneeId} onChange={assigneeId => setF({ ...f, assigneeId })} people={people} none="Nobody" /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-status">Status</FieldLabel><Choice id="nt-status" value={f.status} options={STATUSES} onChange={v => setF({ ...f, status: v })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-pri">Priority</FieldLabel><Choice id="nt-pri" value={f.priority} options={PRIORITIES} onChange={v => setF({ ...f, priority: v })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-due">Due (optional)</FieldLabel><Input id="nt-due" type="date" value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="nt-kind">Type</FieldLabel><Choice id="nt-kind" value={f.type} options={KINDS} onChange={v => setF({ ...f, type: v })} /></div>
          </div>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.title.trim() || !f.projectId}>{saving && <Loader2 className="animate-spin" />} Create task</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Choice<T extends string>({ id, value, options, onChange, placeholder, disabled, label }: { id?: string; label?: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; placeholder?: string; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={v => onChange(v as T)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent className="max-h-72">{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
