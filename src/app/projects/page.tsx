"use client";

import * as React from "react";
import Link from "next/link";
import { FolderKanban, Loader2, Pencil, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, FieldLabel, PageHeader, PageSkeleton, PageTabs, PersonAvatar, Stat, StatGrid, StatusPill } from "@/components/page";
import { api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { FormError, LoadError, PersonSelect, Progress, messageOf, personName, useMe, usePeople, type Employee, type PersonLite } from "@/components/work/shared";

type ProjectStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
type Project = {
  id: string; name: string; key: string; description: string | null; ownerId: string; owner: PersonLite; teamId: string | null;
  team: { id: string; name: string; members: { id: string; name: string }[] } | null;
  tasks: { TODO: number; IN_PROGRESS: number; REVIEW: number; DONE: number }; taskCount: number; progress: number; status: ProjectStatus; canEdit: boolean; updatedAt: string;
};
const STATUS_LABEL: Record<ProjectStatus, string> = { NOT_STARTED: "Not started", IN_PROGRESS: "In progress", COMPLETED: "All tasks done" };
const NO_TEAM = "none";

/** First letters of the name, until the person types a key of their own. */
const suggestKey = (name: string) => {
  const words = name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const key = words.length > 1 ? words.map(w => w[0]).join("") : words[0] ?? "";
  return key.replace(/^[0-9]+/, "").slice(0, 4);
};

function ProjectDialog({ project, onClose, onSaved }: { project: Project | null; onClose: () => void; onSaved: () => void }) {
  const me = useMe();
  const teams = useApi<{ id: string; name: string }[]>(me.isManager ? "/api/projects/teams" : null);
  const people = usePeople(!!project);
  const start = { name: project?.name ?? "", key: project?.key ?? "", description: project?.description ?? "", teamId: project?.teamId ?? null, ownerId: project?.ownerId ?? me.id };
  const [f, setF] = React.useState(start);
  const [ownKey, setOwnKey] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // A team led by someone else stays selectable, so opening the form doesn't lose it.
  const options = [...(teams.data ?? []), ...(project?.team && !teams.data?.some(t => t.id === project.team!.id) ? [project.team] : [])];

  const owners: Employee[] = project ? (people.data ?? [project.owner]).filter((p: Employee) => p.isActive !== false || p.id === project.ownerId) : [];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (project) {
        const changes = {
          ...(f.name.trim() !== project.name ? { name: f.name.trim() } : {}),
          ...(f.description !== (project.description ?? "") ? { description: f.description || null } : {}),
          ...(f.teamId !== project.teamId ? { teamId: f.teamId } : {}),
          ...(f.ownerId !== project.ownerId ? { ownerId: f.ownerId } : {}),
        };
        if (Object.keys(changes).length) await api(`/api/projects/${project.id}`, { method: "PATCH", json: changes });
      } else await api("/api/projects", { method: "POST", json: { name: f.name.trim(), key: f.key, description: f.description || null, teamId: f.teamId } });
      onSaved();
    } catch (err) { setError(messageOf(err)); setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>{project ? `Edit ${project.name}` : "New project"}</DialogTitle><DialogDescription>{project ? `The key ${project.key} can’t change, because every task number starts with it.` : "The key starts every task number, like MKT-12. It can’t be changed later."}</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="pj-name">Name</FieldLabel><Input id="pj-name" required maxLength={100} value={f.name} onChange={e => setF({ ...f, name: e.target.value, key: project || ownKey ? f.key : suggestKey(e.target.value) })} placeholder="Lisbon store opening" /></div>
          {!project && <div className="space-y-1.5"><FieldLabel htmlFor="pj-key">Key</FieldLabel><Input id="pj-key" required minLength={2} maxLength={10} pattern="[A-Z][A-Z0-9]{1,9}" title="2 to 10 letters or digits, starting with a letter" className="font-mono" value={f.key} onChange={e => { setOwnKey(true); setF({ ...f, key: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }); }} placeholder="LSO" /></div>}
          <div className="space-y-1.5"><FieldLabel htmlFor="pj-desc">Description (optional)</FieldLabel><Textarea id="pj-desc" rows={3} maxLength={2000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
          {project && <div className="space-y-1.5"><FieldLabel htmlFor="pj-owner">Owner</FieldLabel><PersonSelect id="pj-owner" value={f.ownerId} people={owners} onChange={id => id && setF({ ...f, ownerId: id })} /></div>}
          {me.isManager && (
            <div className="space-y-1.5"><FieldLabel htmlFor="pj-team">Team</FieldLabel>
              <Select value={f.teamId ?? NO_TEAM} onValueChange={v => setF({ ...f, teamId: v === NO_TEAM ? null : v })}>
                <SelectTrigger id="pj-team"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NO_TEAM}>No team</SelectItem>{options.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[12px] text-muted-foreground">The team’s people are shown as the project’s members.</p>
            </div>
          )}
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.name.trim() || f.key.length < 2}>{saving && <Loader2 className="animate-spin" />} {project ? "Save project" : "Create project"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProjectCard({ p, onEdit }: { p: Project; onEdit: () => void }) {
  const fmt = useRegion();
  const members = p.team?.members ?? [];
  return (
    <li className="surface flex flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="font-mono text-[11.5px] text-muted-foreground">{p.key}</p><h2 className="truncate text-[15px] font-semibold"><Link href={`/tasks?project=${p.id}`} className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{p.name}</Link></h2></div>
        <div className="flex items-center gap-1"><StatusPill status={p.status} label={STATUS_LABEL[p.status]} />{p.canEdit && <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${p.name}`} onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>}</div>
      </div>
      <p className="mt-2 line-clamp-2 flex-1 text-[13px] text-muted-foreground">{p.description || "No description."}</p>
      <div className="mt-4 space-y-1.5">
        <div className="flex justify-between text-[12.5px]"><span className="text-muted-foreground">{p.taskCount ? `${fmt.number(p.tasks.DONE)} of ${fmt.number(p.taskCount)} tasks done` : "No tasks yet"}</span>{p.taskCount > 0 && <span className="tabular font-medium">{p.progress}%</span>}</div>
        <Progress value={p.progress} label={`${p.name} progress`} done={p.status === "COMPLETED"} />
        {p.taskCount > 0 && p.status !== "COMPLETED" && <p className="text-[12px] text-muted-foreground">{p.tasks.TODO} to do, {p.tasks.IN_PROGRESS} in progress, {p.tasks.REVIEW} in review</p>}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t pt-3 text-[12px] text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2"><PersonAvatar name={personName(p.owner)} image={p.owner.image} size="xs" /><span className="truncate">{personName(p.owner)}</span></span>
        {p.team ? (
          <span className="flex shrink-0 items-center gap-2" title={members.map(m => m.name).join(", ")}>
            <span className="flex -space-x-1.5" aria-hidden>{members.slice(0, 4).map(m => <PersonAvatar key={m.id} name={m.name} size="xs" className="ring-2 ring-card" />)}</span>
            {p.team.name}, {members.length} {members.length === 1 ? "person" : "people"}
          </span>
        ) : <span className="shrink-0">No team</span>}
      </div>
    </li>
  );
}

export default function ProjectsPage() {
  const list = useApi<Project[]>("/api/projects");
  const [q, setQ] = React.useState("");
  const [tab, setTab] = React.useState<"all" | ProjectStatus>("all");
  const [dialog, setDialog] = React.useState<Project | "new" | null>(null);
  if (list.loading && !list.data) return <PageSkeleton />;

  const rows = list.data ?? [];
  const count = (s: ProjectStatus) => rows.filter(p => p.status === s).length;
  const total = rows.reduce((n, p) => n + p.taskCount, 0), done = rows.reduce((n, p) => n + p.tasks.DONE, 0);
  const words = q.trim().toLowerCase();
  const shown = rows.filter(p => (tab === "all" || p.status === tab) && (!words || `${p.name} ${p.key} ${p.description ?? ""}`.toLowerCase().includes(words)));
  const create = <Button onClick={() => setDialog("new")}><Plus /> New project</Button>;

  return (
    <div className="space-y-5">
      <PageHeader title="Projects" description="What each project has left to do, and who is on it." actions={!list.error && create} />
      {list.error ? <LoadError error={list.error} what="projects" onRetry={list.reload} /> : rows.length === 0 ? (
        <div className="surface"><EmptyState icon={FolderKanban} title="No projects yet" description="A project groups tasks and shows how many are done." action={create} /></div>
      ) : (
        <>
          <StatGrid>
            <Stat label="Projects" value={rows.length} hint={`${count("NOT_STARTED")} not started`} />
            <Stat label="In progress" value={count("IN_PROGRESS")} />
            <Stat label="All tasks done" value={count("COMPLETED")} />
            <Stat label="Tasks done" value={total ? `${Math.floor((done / total) * 100)}%` : "0%"} hint={`${done} of ${total}`} progress={total ? (done / total) * 100 : 0} />
          </StatGrid>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <PageTabs className="overflow-x-auto" value={tab} onChange={setTab} tabs={[{ value: "all", label: "All", count: rows.length }, { value: "IN_PROGRESS", label: "In progress", count: count("IN_PROGRESS") }, { value: "NOT_STARTED", label: "Not started", count: count("NOT_STARTED") }, { value: "COMPLETED", label: "Done", count: count("COMPLETED") }]} />
            <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" /><Input aria-label="Search projects" className="pl-8" placeholder="Search projects" value={q} onChange={e => setQ(e.target.value)} /></div>
          </div>
          {shown.length === 0 ? <div className="surface"><EmptyState icon={FolderKanban} title="No projects match" description="Try another word or tab." /></div>
            : <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{shown.map(p => <ProjectCard key={p.id} p={p} onEdit={() => setDialog(p)} />)}</ul>}
        </>
      )}
      {dialog && <ProjectDialog project={dialog === "new" ? null : dialog} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); list.reload(); }} />}
    </div>
  );
}
