"use client";

import * as React from "react";
import { Loader2, MoreHorizontal, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, FieldLabel, PersonAvatar, Segmented, Skeleton, Stat, StatGrid, StatusPill } from "@/components/page";
import { ShowMore, usePaged } from "@/components/paged";
import { api, useApi } from "@/components/use-api";
import { useRegion } from "@/components/region";
import { ConfirmDialog, FormError, LoadError, PersonSelect, Progress, messageOf, personName, useMe, type Employee, type PersonLite } from "@/components/work/shared";
import { Choice } from "@/components/work/tasks";

type KeyResult = { id: string; title: string; unit: string; startValue: number; targetValue: number; currentValue: number };
type GoalStatus = "ON_TRACK" | "AT_RISK" | "OFF_TRACK" | "COMPLETED";
type GoalScope = "INDIVIDUAL" | "TEAM" | "COMPANY";
type Goal = {
  id: string; ownerId: string; owner: PersonLite; title: string; description: string | null; scope: GoalScope; status: GoalStatus; progress: number; dueDate: string | null;
  parentId: string | null; parent: { id: string; title: string } | null; cycle: { id: string; name: string } | null; keyResults: KeyResult[];
};
const GOAL_STATUS: { value: GoalStatus; label: string; pill: string }[] = [
  { value: "ON_TRACK", label: "On track", pill: "ACTIVE" }, { value: "AT_RISK", label: "At risk", pill: "PENDING" },
  { value: "OFF_TRACK", label: "Off track", pill: "OVERDUE" }, { value: "COMPLETED", label: "Completed", pill: "DONE" },
];
const SCOPES: { value: GoalScope; label: string }[] = [{ value: "INDIVIDUAL", label: "One person" }, { value: "TEAM", label: "Team" }, { value: "COMPANY", label: "Company" }];
const NONE = "none";
type Draft = { key: string; title: string; start: string; target: string; unit: string };
const blankResult = (): Draft => ({ key: Math.random().toString(36).slice(2), title: "", start: "0", target: "100", unit: "%" });

function ResultFields({ r, n, onChange, onRemove }: { r: Draft; n: number; onChange: (p: Partial<Draft>) => void; onRemove?: () => void }) {
  return (
    <li className="space-y-2 rounded-lg border p-2.5">
      <div className="flex gap-2"><Input aria-label={`Key result ${n}`} maxLength={200} value={r.title} onChange={e => onChange({ title: e.target.value })} placeholder="Days from offer to first shift" />{onRemove && <Button type="button" variant="ghost" size="icon" aria-label={`Remove key result ${n}`} onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></Button>}</div>
      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1 text-[12px] text-muted-foreground">From<Input required type="number" step="any" value={r.start} onChange={e => onChange({ start: e.target.value })} /></label>
        <label className="space-y-1 text-[12px] text-muted-foreground">To<Input required type="number" step="any" value={r.target} onChange={e => onChange({ target: e.target.value })} /></label>
        <label className="space-y-1 text-[12px] text-muted-foreground">Unit<Input maxLength={20} value={r.unit} onChange={e => onChange({ unit: e.target.value })} /></label>
      </div>
    </li>
  );
}
const toResult = (r: Draft) => ({ title: r.title.trim(), unit: r.unit.trim(), startValue: Number(r.start), targetValue: Number(r.target) });

function GoalDialog({ goal, people, parents, onClose, onSaved }: { goal: Goal | null; people: Employee[]; parents: { id: string; title: string }[]; onClose: () => void; onSaved: () => void }) {
  const me = useMe();
  const cycles = useApi<{ id: string; name: string; status: string }[]>(goal ? null : "/api/performance/cycles");
  const [f, setF] = React.useState({ title: goal?.title ?? "", description: goal?.description ?? "", scope: goal?.scope ?? ("INDIVIDUAL" as GoalScope), ownerId: goal?.ownerId ?? me.id, dueDate: goal?.dueDate?.slice(0, 10) ?? "", parentId: goal?.parentId ?? NONE, cycleId: NONE });
  const [results, setResults] = React.useState<Draft[]>(() => (goal ? [] : [blankResult()]));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const parentId = f.parentId === NONE ? null : f.parentId;
    try {
      if (goal) {
        const changes = {
          ...(f.title.trim() !== goal.title ? { title: f.title.trim() } : {}), ...(f.description !== (goal.description ?? "") ? { description: f.description || null } : {}),
          ...(f.dueDate !== (goal.dueDate?.slice(0, 10) ?? "") ? { dueDate: f.dueDate || null } : {}), ...(parentId !== goal.parentId ? { parentId } : {}),
        };
        if (Object.keys(changes).length) await api(`/api/performance/goals/${goal.id}`, { method: "PATCH", json: changes });
      } else {
        await api("/api/performance/goals", { method: "POST", json: { title: f.title.trim(), description: f.description || null, scope: f.scope, ownerId: f.ownerId, dueDate: f.dueDate || null, parentId, cycleId: f.cycleId === NONE ? null : f.cycleId, keyResults: results.filter(r => r.title.trim()).map(toResult) } });
      }
      onSaved();
    } catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  const options = [...parents.filter(p => p.id !== goal?.id), ...(goal?.parent && !parents.some(p => p.id === goal.parent!.id) ? [goal.parent] : [])];
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>{goal ? "Edit goal" : "New goal"}</DialogTitle><DialogDescription>{goal ? "Key results are changed on the goal itself." : "Progress is the average of its key results."}</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><FieldLabel htmlFor="gl-title">Goal</FieldLabel><Input id="gl-title" required minLength={2} maxLength={200} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="New people are productive sooner" /></div>
          <div className="space-y-1.5"><FieldLabel htmlFor="gl-why">Why it matters (optional)</FieldLabel><Textarea id="gl-why" rows={2} maxLength={4000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {!goal && <div className="space-y-1.5"><FieldLabel htmlFor="gl-who">Owner</FieldLabel><PersonSelect id="gl-who" value={f.ownerId} people={people} onChange={id => id && setF({ ...f, ownerId: id })} /></div>}
            {!goal && <div className="space-y-1.5"><FieldLabel htmlFor="gl-scope">For</FieldLabel><Choice id="gl-scope" value={f.scope} options={me.isManager ? SCOPES : SCOPES.slice(0, 2)} onChange={scope => setF({ ...f, scope })} /></div>}
            <div className="space-y-1.5"><FieldLabel htmlFor="gl-due">Due (optional)</FieldLabel><Input id="gl-due" type="date" value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} /></div>
            <div className="space-y-1.5"><FieldLabel htmlFor="gl-parent">Supports</FieldLabel><Choice id="gl-parent" value={f.parentId} options={[{ value: NONE, label: "No other goal" }, ...options.map(p => ({ value: p.id, label: p.title }))]} onChange={parentId => setF({ ...f, parentId })} /></div>
            {!goal && (cycles.data ?? []).some(c => c.status !== "CLOSED") && <div className="space-y-1.5"><FieldLabel htmlFor="gl-cycle">Review cycle</FieldLabel><Choice id="gl-cycle" value={f.cycleId} options={[{ value: NONE, label: "None" }, ...cycles.data!.filter(c => c.status !== "CLOSED").map(c => ({ value: c.id, label: c.name }))]} onChange={cycleId => setF({ ...f, cycleId })} /></div>}
          </div>
          {!goal && (
            <fieldset className="space-y-2"><legend className="mb-1.5 text-[12.5px] font-medium">Key results</legend>
              <ul className="space-y-2">{results.map((r, i) => <ResultFields key={r.key} r={r} n={i + 1} onChange={p => setResults(all => all.map(x => (x.key === r.key ? { ...x, ...p } : x)))} onRemove={() => setResults(all => all.filter(x => x.key !== r.key))} />)}</ul>
              {results.length < 10 && <Button type="button" size="sm" variant="outline" onClick={() => setResults([...results, blankResult()])}><Plus /> Add key result</Button>}
            </fieldset>
          )}
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !f.title.trim()}>{saving && <Loader2 className="animate-spin" />} {goal ? "Save goal" : "Create goal"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResultDialog({ goal, onClose, onSaved }: { goal: Goal; onClose: () => void; onSaved: () => void }) {
  const [r, setR] = React.useState(blankResult);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try { await api(`/api/performance/goals/${goal.id}`, { method: "PATCH", json: { addKeyResult: toResult(r) } }); onSaved(); }
    catch (err) { setError(messageOf(err)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader><DialogTitle>Add a key result</DialogTitle><DialogDescription>For “{goal.title}”. It counts towards the goal’s progress straight away.</DialogDescription></DialogHeader>
          <ul><ResultFields r={r} n={1} onChange={p => setR({ ...r, ...p })} /></ul>
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !r.title.trim()}>{saving && <Loader2 className="animate-spin" />} Add key result</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Current value with its own save button, so a number is never stored by accident. */
function ValueForm({ label, value, suffix, onSave }: { label: string; value: number; suffix: string; onSave: (n: number) => Promise<void> }) {
  const [text, setText] = React.useState(String(value));
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setText(String(value)); }, [value]);
  const changed = text.trim() !== "" && Number(text) !== value;
  return (
    <form className="flex items-center gap-2" onSubmit={async e => { e.preventDefault(); if (!changed) return; setBusy(true); await onSave(Number(text)); setBusy(false); }}>
      <Input type="number" step="any" aria-label={label} className="w-24 text-right" value={text} onChange={e => setText(e.target.value)} />
      <span className="text-[12.5px] text-muted-foreground">{suffix}</span>
      {changed && <Button type="submit" size="sm" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>}
    </form>
  );
}

function GoalCard({ goal, canEdit, onEdit, onChanged }: { goal: Goal; canEdit: boolean; onEdit: () => void; onChanged: () => void }) {
  const fmt = useRegion();
  const { toast } = useToast();
  const [ask, setAsk] = React.useState<{ kind: "goal" } | { kind: "result"; r: KeyResult } | { kind: "add" } | null>(null);
  const change = async (url: string, json: object) => {
    try { await api(url, { method: "PATCH", json }); onChanged(); }
    catch (e) { toast({ variant: "destructive", title: "The goal wasn’t updated", description: messageOf(e) }); }
  };
  const status = GOAL_STATUS.find(s => s.value === goal.status) ?? GOAL_STATUS[0];
  const late = goal.status !== "COMPLETED" && !!goal.dueDate && goal.dueDate.slice(0, 10) < fmt.today();
  return (
    <li className="surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-[15px] font-semibold">{goal.title}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground"><PersonAvatar name={personName(goal.owner)} image={goal.owner.image} size="xs" />{personName(goal.owner)}<span>{SCOPES.find(s => s.value === goal.scope)?.label}</span>{goal.dueDate && <span className={late ? "text-destructive" : undefined}>{late ? "Was due" : "Due"} {fmt.day(goal.dueDate)}</span>}{goal.cycle && <span>{goal.cycle.name}</span>}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <StatusPill status={status.pill} label={status.label} />
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Actions for ${goal.title}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onEdit}><Pencil className="h-4 w-4" /> Edit goal</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setAsk({ kind: "add" })}><Plus className="h-4 w-4" /> Add key result</DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onSelect={() => setAsk({ kind: "goal" })}><Trash2 className="h-4 w-4" /> Delete goal</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {goal.description && <p className="mt-2 whitespace-pre-wrap break-words text-[13px] text-muted-foreground">{goal.description}</p>}
      {goal.parent && <p className="mt-2 text-[12.5px] text-muted-foreground">Supports “{goal.parent.title}”</p>}
      <div className="mt-4 flex items-center gap-3"><div className="flex-1"><Progress value={goal.progress} label={`${goal.title} progress`} done={goal.status === "COMPLETED"} /></div><span className="tabular text-[12.5px] font-medium">{Math.round(goal.progress)}%</span></div>
      {goal.keyResults.length > 0 && (
        <ul className="mt-3 divide-y border-t">
          {goal.keyResults.map(k => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 basis-40 break-words">{k.title}</span>
              {canEdit ? (
                <span className="flex items-center gap-1"><ValueForm label={`Current value of ${k.title}`} value={k.currentValue} suffix={`of ${fmt.number(k.targetValue)} ${k.unit}`} onSave={currentValue => change(`/api/performance/key-results/${k.id}`, { currentValue })} /><Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Delete key result ${k.title}`} onClick={() => setAsk({ kind: "result", r: k })}><Trash2 className="h-3.5 w-3.5" /></Button></span>
              ) : <span className="tabular text-muted-foreground">{fmt.number(k.currentValue)} of {fmt.number(k.targetValue)} {k.unit}</span>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="w-36"><Choice label={`Status of ${goal.title}`} value={goal.status} options={GOAL_STATUS} onChange={s => change(`/api/performance/goals/${goal.id}`, { status: s })} /></div>
          {goal.keyResults.length === 0 && <ValueForm label={`Progress of ${goal.title}`} value={goal.progress} suffix="% done" onSave={n => change(`/api/performance/goals/${goal.id}`, { progress: Math.max(0, Math.min(100, n)) })} />}
        </div>
      )}
      {ask?.kind === "add" && <ResultDialog goal={goal} onClose={() => setAsk(null)} onSaved={() => { setAsk(null); onChanged(); }} />}
      {ask?.kind === "goal" && <ConfirmDialog title={`Delete “${goal.title}”?`} description="The goal, its key results and its progress are removed for good. Goals that support it stay." action="Delete goal" onClose={() => setAsk(null)} onConfirm={async () => { await api(`/api/performance/goals/${goal.id}`, { method: "DELETE" }); onChanged(); }} />}
      {ask?.kind === "result" && <ConfirmDialog title="Delete this key result?" description={`“${ask.r.title}” and its value are removed, and the goal’s progress is worked out again.`} action="Delete key result" onClose={() => setAsk(null)} onConfirm={async () => { await api(`/api/performance/key-results/${ask.r.id}`, { method: "DELETE" }); onChanged(); }} />}
    </li>
  );
}

export function GoalsTab({ people }: { people: Employee[] }) {
  const me = useMe();
  const [scope, setScope] = React.useState<"mine" | "team" | "company">("mine");
  const goals = usePaged<Goal, { summary: { total: number; completed: number; atRisk: number; averageProgress: number } }>(`/api/performance/goals?scope=${scope}`);
  const above = useApi<{ id: string; title: string }[]>("/api/performance/goals/options");
  const [dialog, setDialog] = React.useState<Goal | "new" | null>(null);
  const rows = goals.items, summary = goals.page?.summary;
  // The same rule the server applies: yourself, your reports if you are a manager, anyone if you are in HR.
  const mayEdit = (ownerId: string) => ownerId === me.id || me.isHr || (me.role === "PM" && people.some(p => p.id === ownerId && p.managerId === me.id));
  const add = <Button onClick={() => setDialog("new")}><Plus /> New goal</Button>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><Segmented value={scope} onChange={setScope} options={[{ value: "mine", label: "Mine" }, { value: "team", label: "Team" }, { value: "company", label: "Company" }]} />{add}</div>
      {goals.error ? <LoadError error={goals.error} what="goals" onRetry={goals.reload} /> : !summary || (goals.loading && !rows.length) ? <Skeleton className="h-72" /> : rows.length === 0 ? (
        <div className="surface"><EmptyState icon={Target} title={scope === "mine" ? "You have no goals yet" : scope === "team" ? "No team goals yet" : "No company goals yet"} description="A goal works best with two or three results you can measure." action={add} /></div>
      ) : (
        <>
          <StatGrid>
            <Stat label="Goals" value={summary.total} hint={`${summary.completed} completed`} />
            <Stat label="At risk or off track" value={summary.atRisk} tone="warn" />
            <Stat label="Average progress" value={`${summary.averageProgress}%`} progress={summary.averageProgress} />
          </StatGrid>
          <ul className="grid items-start gap-4 xl:grid-cols-2">{rows.map(g => <GoalCard key={g.id} goal={g} canEdit={mayEdit(g.ownerId)} onEdit={() => setDialog(g)} onChanged={goals.reload} />)}</ul>
          <ShowMore list={goals} label="Show more goals" className="flex flex-col items-center gap-2" />
        </>
      )}
      {dialog && <GoalDialog goal={dialog === "new" ? null : dialog} people={people.filter(p => p.isActive !== false && mayEdit(p.id))} parents={above.data ?? []} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); goals.reload(); above.reload(); }} />}
    </div>
  );
}
