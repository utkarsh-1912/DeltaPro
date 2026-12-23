"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronDown, Columns3, List, ListTodo, Plus, Rows3, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, PageHeader, PageSkeleton, Segmented } from "@/components/page";
import { ShowMore, usePaged, useSettled } from "@/components/paged";
import { api, useApi } from "@/components/use-api";
import { LoadError, messageOf, personName, useMe, usePeople } from "@/components/work/shared";
import { NewTaskDialog, PRIORITIES, TaskBoard, TaskList, countOf, type ProjectLite, type TaskCount, type Task, type TaskFields } from "@/components/work/tasks";
import { TaskSheet } from "@/components/work/task-sheet";

const NOBODY = "nobody";
const OPEN_AT_ONCE = 500;

function Filter({ label, values, options, onChange }: { label: string; values: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline">{label}{values.length > 0 && <span className="tabular text-primary">{values.length}</span>}<ChevronDown className="h-3.5 w-3.5 opacity-60" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 w-60 overflow-y-auto">
        {options.map(o => (
          <DropdownMenuCheckboxItem key={o.value} checked={values.includes(o.value)} onSelect={e => e.preventDefault()} onCheckedChange={on => onChange(on ? [...values, o.value] : values.filter(v => v !== o.value))}><span className="truncate">{o.label}</span></DropdownMenuCheckboxItem>
        ))}
        {values.length > 0 && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => onChange([])}>Clear</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TasksScreen() {
  const { toast } = useToast();
  const me = useMe();
  const params = useSearchParams();
  const projects = useApi<ProjectLite[]>("/api/projects");
  const people = usePeople();
  const [view, setView] = React.useState<"board" | "lanes" | "list">("board");
  const [q, setQ] = React.useState("");
  const [assignees, setAssignees] = React.useState<string[]>([]);
  const [priorities, setPriorities] = React.useState<string[]>([]);
  const [creating, setCreating] = React.useState(false);
  const [lastProject, setLastProject] = React.useState("");

  // The project filter and the open task live in the address, so both can be shared.
  const inProjects = (params.get("project") ?? "").split(",").filter(Boolean);
  const words = useSettled(q.trim());
  const query = new URLSearchParams({
    ...(inProjects.length ? { projectId: inProjects.join(",") } : {}), ...(assignees.length ? { assigneeId: assignees.join(",") } : {}), ...(priorities.length ? { priority: priorities.join(",") } : {}), ...(words ? { q: words } : {}),
  }).toString();
  const asList = view === "list";
  // The list shows every task a page at a time. The board shows open tasks together and pages through finished ones.
  const main = usePaged<Task, { counts: TaskCount[] }>(asList ? `/api/tasks?${query}` : `/api/tasks?status=open&${query}`, { limit: asList ? undefined : OPEN_AT_ONCE });
  const done = usePaged<Task, { counts: TaskCount[] }>(asList ? null : `/api/tasks?status=DONE&${query}`);
  const [counts, setCounts] = React.useState<TaskCount[]>([]);
  React.useEffect(() => { if (main.page) setCounts(main.page.counts); }, [main.page]);
  React.useEffect(() => { if (done.page) setCounts(done.page.counts); }, [done.page]);
  const openId = params.get("task");
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    window.history.replaceState(null, "", next.size ? `/tasks?${next}` : "/tasks");
  };

  const both = (fn: (all: Task[]) => Task[]) => { main.change(fn); done.change(fn); };
  const inMain = new Set(main.items.map(t => t.id));
  const shown = asList ? main.items : [...main.items, ...done.items.filter(t => !inMain.has(t.id))];
  const latest = React.useRef<Task[]>([]); // a change is confirmed after the render that showed it
  React.useEffect(() => { latest.current = shown; });
  /** Moves tasks between the counts, which cover more than what is loaded. */
  const recount = (from: Task | null, to: Task | null) => setCounts(all => [...all, ...(from ? [{ status: from.status, priority: from.priority, count: -1 }] : []), ...(to ? [{ status: to.status, priority: to.priority, count: 1 }] : [])]);
  const merge = (t: Partial<Task> & { id: string }) => {
    const before = latest.current.find(x => x.id === t.id);
    both(all => all.map(x => (x.id === t.id ? { ...x, ...t } : x)));
    if (before) recount(before, { ...before, ...t });
  };
  const added = (t: Task) => { main.change(all => [t, ...all]); recount(null, t); setLastProject(t.projectId); };
  const removed = (id: string) => { recount(latest.current.find(t => t.id === id) ?? null, null); both(all => all.filter(t => t.id !== id)); };
  const patch = async (task: Task, fields: TaskFields) => {
    const who = "assigneeId" in fields ? { assignee: people.data?.find(p => p.id === fields.assigneeId) ?? null } : {};
    merge({ id: task.id, ...fields, ...who });
    try { merge(await api<Task>(`/api/tasks/${task.id}`, { method: "PATCH", json: fields })); }
    catch (e) {
      // Put back only what this change touched; anything else may have moved on.
      const before = Object.fromEntries(Object.keys(fields).map(k => [k, task[k as keyof Task]]));
      merge({ id: task.id, ...before, ...("assigneeId" in fields ? { assignee: task.assignee } : {}) });
      toast({ variant: "destructive", title: `${task.key} wasn’t changed`, description: messageOf(e) });
    }
  };

  const failed = main.error ?? done.error;
  if (failed) return <div className="space-y-5"><PageHeader title="Tasks" /><LoadError error={failed} what="tasks" onRetry={() => { main.reload(); done.reload(); }} /></div>;
  if (!main.page || (projects.loading && !projects.data)) return <PageSkeleton />;

  const allProjects = projects.data ?? [];
  const active = (people.data ?? []).filter(p => p.isActive !== false);
  const filtered = query !== "";
  const total = countOf(counts), finished = countOf(counts, "DONE");
  const mineOnly = assignees.length === 1 && assignees[0] === me.id;
  const clear = () => { setQ(""); setAssignees([]); setPriorities([]); setParam("project", null); };
  const only = inProjects.length === 1 ? allProjects.find(p => p.id === inProjects[0]) : undefined;
  const projectId = only?.id ?? (lastProject || (allProjects.length === 1 ? allProjects[0].id : ""));
  const shared = { tasks: shown, people: active, onOpen: (id: string) => setParam("task", id), onPatch: patch };

  return (
    <div className="space-y-5">
      <PageHeader
        title={only ? only.name : "Tasks"}
        crumbs={only ? [{ label: "Projects", href: "/projects" }, { label: only.key }] : undefined}
        description={`${total} ${total === 1 ? "task" : "tasks"}, ${finished} done.`}
        actions={allProjects.length > 0 && <Button onClick={() => setCreating(true)}><Plus /> New task</Button>}
      />
      {projects.error && <LoadError error={projects.error} what="projects" onRetry={projects.reload} />}
      {!projects.error && allProjects.length === 0 ? (
        <div className="surface"><EmptyState icon={ListTodo} title="Create a project first" description="Every task belongs to a project." action={<Button asChild><Link href="/projects">Go to projects</Link></Button>} /></div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-60"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" /><Input aria-label="Search tasks" className="pl-8" placeholder="Search tasks" value={q} onChange={e => setQ(e.target.value)} /></div>
            <Filter label="Project" values={inProjects} options={allProjects.map(p => ({ value: p.id, label: `${p.key} · ${p.name}` }))} onChange={v => setParam("project", v.join(","))} />
            <Filter label="Assignee" values={assignees} options={[{ value: NOBODY, label: "Nobody" }, ...active.map(p => ({ value: p.id, label: personName(p) }))]} onChange={setAssignees} />
            <Filter label="Priority" values={priorities} options={PRIORITIES} onChange={setPriorities} />
            <Button variant={mineOnly ? "secondary" : "ghost"} aria-pressed={mineOnly} onClick={() => setAssignees(mineOnly ? [] : [me.id])}>Assigned to me</Button>
            {filtered && <Button variant="ghost" onClick={clear}><X /> Clear filters</Button>}
            <div className="sm:ml-auto"><Segmented value={view} onChange={setView} options={[{ value: "board", label: "Board", icon: Columns3 }, { value: "lanes", label: "By priority", icon: Rows3 }, { value: "list", label: "List", icon: List }]} /></div>
          </div>
          {!asList && main.hasMore && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3.5 py-2 text-[13px]">
              Showing {main.items.length} of {total - finished} open tasks, the last changed first. Filter to see fewer.
              <ShowMore list={main} label="Show more open tasks" className="flex items-center gap-3" />
            </div>
          )}
          {asList ? (
            shown.length ? <><TaskList {...shared} /><ShowMore list={main} label="Show more tasks" className="flex flex-col items-center gap-2" /></> : <div className="surface"><EmptyState icon={ListTodo} title={filtered ? "No tasks match" : "No tasks yet"} description={filtered ? "Try fewer filters." : "Create one, or add it straight to a column on the board."} action={filtered ? <Button variant="outline" onClick={clear}>Clear filters</Button> : undefined} /></div>
          ) : <TaskBoard {...shared} lanes={view === "lanes"} projects={allProjects} projectId={projectId} onAdded={added} counts={counts} moreDone={<ShowMore list={done} label="Show older finished tasks" className="mt-2 flex flex-col items-center gap-2" />} />}
        </>
      )}
      {creating && <NewTaskDialog projects={allProjects} people={active} projectId={projectId} onClose={() => setCreating(false)} onAdded={added} />}
      {openId && <TaskSheet key={openId} id={openId} people={active} onClose={() => setParam("task", null)} onChanged={merge} onDeleted={id => { removed(id); setParam("task", null); }} />}
    </div>
  );
}

export default function TasksPage() {
  return <React.Suspense fallback={<PageSkeleton />}><TasksScreen /></React.Suspense>;
}
